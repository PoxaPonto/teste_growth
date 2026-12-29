import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'
import { criarCifra } from '../../lib/cifra.ts'
import { publicar, type Modo } from '../conversas/repositorio.ts'
import { MAXIMO_POR_MINUTO, mensagensNoUltimoMinuto, type ResultadoEnvio } from '../mensagens/servico.ts'
import { lerIdentificacao, type Leitura } from './leitura.ts'
import type { ServicoIdentidade } from './servico.ts'

/** Se o processo cair no meio, a pessoa volta a poder tentar depois disto. */
const VERIFICACAO_PRESA = '30 seconds'
const AVISO_ACIDENTE = 'Sofreu um acidente, roubo ou furto? Não espere pelo chat: ligue para o 0800 da associação, que atende 24 horas. O prazo para comunicar é de 48 horas.'
const ACIDENTE = /bat(eram|i|ida|eu)\b|acident|colis|roub|furt|sinistr|capot/i

const TEXTOS = {
  inicio: 'Olá! Sou o assistente virtual da associação. Para começar, digite seu CPF.',
  pedirCpf: 'Certo. Antes, preciso confirmar que é você. Digite seu CPF.',
  repetirCpf: 'Para começar, preciso do seu CPF, com os 11 números.',
  cpfInvalido: 'Este CPF não existe. Confira os números e digite de novo.',
  cpfIncompleto: 'Não reconheci um CPF. Ele tem 11 números, como 000.000.000-00.',
  pedirData: 'Obrigado. Agora digite sua data de nascimento, como 25/08/1990.',
  repetirData: 'Falta só a sua data de nascimento, com dia, mês e ano, como 25/08/1990.',
  dataInvalida: 'Esta não é uma data de nascimento válida. Confira e digite de novo, como 25/08/1990.',
  anoIncompleto: 'Digite o ano com 4 números, como 25/08/1990.',
  verificando: 'Estou confirmando seus dados. Só um instante.',
  indisponivel: 'O sistema da associação não respondeu. Esta tentativa não contou. Digite sua data de nascimento de novo em instantes.',
}
const naoConfere = (n: number) =>
  `Os dados não conferem. ${n === 1 ? 'Resta 1 tentativa.' : `Restam ${n} tentativas.`} Digite a data de nascimento de novo. Se o erro foi no CPF, digite o CPF.`

interface Estado { modo: Modo; cpf_informado: Buffer | null; verificando: boolean }

/** Pede CPF e data de nascimento dentro do chat. Nenhuma mensagem desta fase chega a IA. */
export function criarIdentificacaoNoChat(
  pool: pg.Pool, identidade: Pick<ServicoIdentidade, 'verificar'>, chaveMestra: string,
  aoVerificar: (associadoId: number) => void, aoFalhar: (erro: unknown) => void = () => {},
) {
  const cifra = criarCifra(chaveMestra, 'cpf-informado')
  const dizer = (db: pg.Pool | pg.PoolClient, conversaId: string, texto: string) => publicar(db, conversaId, 'bot', texto, undefined, true)

  function proximaPergunta(l: Leitura, tinhaCpf: boolean) {
    if (l.problema === 'cpf_invalido') return TEXTOS.cpfInvalido
    if (!tinhaCpf && !l.cpf) return l.temPedido ? TEXTOS.pedirCpf : l.problema ? TEXTOS.cpfIncompleto : TEXTOS.repetirCpf
    if (l.problema === 'data_invalida') return TEXTOS.dataInvalida
    if (l.problema === 'ano_incompleto') return TEXTOS.anoIncompleto
    return l.cpf ? TEXTOS.pedirData : TEXTOS.repetirData
  }

  /** null: a conversa ja passou desta fase, e a mensagem segue o caminho normal. */
  async function receber(conversaId: string, clienteId: string, texto: string): Promise<ResultadoEnvio | null> {
    const l = lerIdentificacao(texto)
    const r = await emTransacao(pool, async (tx): Promise<{ envio: ResultadoEnvio; verificar?: { cpf: string; nascimento: string } } | null> => {
      const { rows: [c] } = await tx.query<Estado>(
        `SELECT modo, cpf_informado, coalesce(verificando_desde > now() - $2::interval, false) AS verificando
         FROM atendimento.conversas WHERE id = $1 FOR UPDATE`, [conversaId, VERIFICACAO_PRESA])
      const { rows: [anterior] } = await tx.query<{ id: number }>(
        'SELECT id FROM atendimento.mensagens WHERE conversa_id = $1 AND cliente_id = $2', [conversaId, clienteId])
      if (anterior) return { envio: { ok: true, id: anterior.id, repetida: true } }
      if (c!.modo !== 'identificacao') return null
      if (await mensagensNoUltimoMinuto(tx, conversaId) >= MAXIMO_POR_MINUTO) return { envio: { ok: false, motivo: 'muitas_mensagens' } }

      // O pedido fica pendente e o bot responde quando a identidade for confirmada.
      const { rows: [nova] } = await tx.query<{ id: number }>(
        `INSERT INTO atendimento.mensagens (conversa_id, autor, texto, cliente_id, identificacao, processada_em)
         VALUES ($1, 'associado', $2, $3, $4, CASE WHEN $4 THEN now() END) RETURNING id`,
        [conversaId, l.mascarado, clienteId, !l.temPedido])
      const envio = { ok: true, id: nova!.id, repetida: false } as const
      if (l.temPedido && ACIDENTE.test(l.mascarado)) await publicar(tx, conversaId, 'sistema', AVISO_ACIDENTE, undefined, true)
      if (c!.verificando) {
        await dizer(tx, conversaId, TEXTOS.verificando)
        return { envio }
      }

      const cpf = l.cpf ?? (c!.cpf_informado && l.problema !== 'cpf_invalido' ? cifra.decifrar(c!.cpf_informado, conversaId) : null)
      const verificar = cpf && l.nascimento ? { cpf, nascimento: l.nascimento } : undefined
      await tx.query(
        `UPDATE atendimento.conversas SET ultima_atividade = now(), cpf_informado = $2,
           verificando_desde = CASE WHEN $3 THEN now() END WHERE id = $1`,
        [conversaId, cpf && cifra.cifrar(cpf, conversaId), Boolean(verificar)])
      if (!verificar) await dizer(tx, conversaId, proximaPergunta(l, c!.cpf_informado !== null))
      return { envio, ...(verificar && { verificar }) }
    })
    if (!r) return null
    // O ERP pode levar 10 s: quem enviou nao espera, e a tela mostra "digitando".
    if (r.verificar) void concluir(conversaId, clienteId, r.verificar).catch(aoFalhar)
    return r.envio
  }

  async function concluir(conversaId: string, tentativaId: string, dados: { cpf: string; nascimento: string }) {
    let texto = TEXTOS.indisponivel
    try {
      const r = await identidade.verificar({ conversaId, tentativaId, ...dados })
      if (r.resultado === 'verificado') return aoVerificar(r.associadoId)
      // A passagem para o atendente ja publicou o aviso.
      if (r.resultado === 'bloqueado') return
      if (r.resultado === 'nao_confere') texto = naoConfere(r.tentativas_restantes)
    } catch (erro) {
      aoFalhar(erro)
    }
    await emTransacao(pool, async (tx) => {
      const { rowCount } = await tx.query(
        "UPDATE atendimento.conversas SET verificando_desde = NULL WHERE id = $1 AND modo = 'identificacao'", [conversaId])
      if (rowCount) await dizer(tx, conversaId, texto)
    })
  }

  return {
    receber,
    async iniciar(conversaId: string) {
      await publicar(pool, conversaId, 'sistema', AVISO_ACIDENTE, undefined, true)
      await dizer(pool, conversaId, TEXTOS.inicio)
    },
    /** Quem desistiu no meio nao deixa o CPF guardado. */
    limparAbandonados: () => pool.query(
      `UPDATE atendimento.conversas SET cpf_informado = NULL
       WHERE cpf_informado IS NOT NULL AND ultima_atividade < now() - interval '30 minutes'`),
  }
}
