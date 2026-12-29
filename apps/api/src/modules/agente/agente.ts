import type pg from 'pg'
import { ErroErp } from '../../erp/cliente.ts'
import { hoje } from '../../lib/datas.ts'
import { dataBr } from '../../lib/formato.ts'
import type { ConfigIa } from '../configuracao/servico.ts'
import type { Anexo } from '../conversas/repositorio.ts'
import type { Contexto, Resposta } from '../mensagens/worker.ts'
import { FERRAMENTAS, type ExecutarFerramenta, type ResultadoFerramenta } from './ferramentas.ts'
import { montarInstrucoes } from './instrucoes.ts'
import { ErroIa, type MensagemIa, type Modelo } from './modelo.ts'
import { afirmacoesSemProva, prometeAtendente, valoresSemOrigem, type Situacao } from './validador.ts'

const MAXIMO_CHAMADAS = 5
const MAXIMO_HISTORICO = 30
/** Teto de respostas por conversa, para ninguem gastar a chave sem fim. */
const MAXIMO_TURNOS = 40
const AVISO_DEMORA_MS = 5000
const ERP_FORA = 'O sistema da associação não respondeu agora, então não consigo consultar seus dados com segurança. Tente de novo em alguns minutos ou, se preferir, peça um atendente.'

interface Dependencias {
  pool: pg.Pool
  executar: ExecutarFerramenta
  obterConfig: () => Promise<ConfigIa | null>
  criarModelo: (config: ConfigIa) => Modelo
}

const limpar = (texto: string) => texto.replace(/\*\*|__|^#+\s*|\[Cartão enviado:[^\]]*\]/gm, '').trim()

export function criarAgente({ pool, executar, obterConfig, criarModelo }: Dependencias) {
  return async function responder(c: Contexto): Promise<Resposta> {
    const inicio = performance.now()
    const config = await obterConfig()
    if (!config) throw new ErroIa('IA: nao configurada')
    const { rows: [uso] } = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM atendimento.turnos_ia WHERE conversa_id = $1', [c.conversaId])
    if (uso!.n >= MAXIMO_TURNOS) return { transferir: 'conversa_longa' }

    const modelo = criarModelo(config)
    const medida = { chamadas: 0, entrada: 0, cache: 0, saida: 0, ia: 0, bloqueados: 0, ferramentas: [] as string[] }
    const aviso = setTimeout(() => void c.avisar('Ainda estou consultando o sistema. Só mais um instante.'), AVISO_DEMORA_MS)
    try {
      return await conversar()
    } finally {
      clearTimeout(aviso)
      if (medida.chamadas) {
        await pool.query(
          `INSERT INTO atendimento.turnos_ia (conversa_id, provedor, modelo, chamadas, tokens_entrada, tokens_cache,
             tokens_saida, ferramentas, latencia_ia_ms, latencia_total_ms, valores_bloqueados)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [c.conversaId, config.provedor, config.modelo, medida.chamadas, medida.entrada, medida.cache, medida.saida,
            medida.ferramentas, Math.round(medida.ia), Math.round(performance.now() - inicio), medida.bloqueados])
      }
    }

    async function conversar(): Promise<Resposta> {
      const mensagens: MensagemIa[] = [
        { role: 'system', content: montarInstrucoes(c.veiculos, hoje()) },
        ...c.historico.slice(-MAXIMO_HISTORICO).map((m): MensagemIa => m.autor === 'associado'
          ? { role: 'user', content: m.texto }
          : { role: 'assistant', content: m.texto + descreverAnexo(m.anexo, m.estado_acordo) }),
      ]
      // O que o associado escreveu nunca conta como origem de um valor.
      const fontes = [dataBr(hoje()), ...c.historico.filter((m) => m.autor === 'bot').map((m) => m.texto)]
      const anexos: Anexo[] = []
      const reservas: string[] = []
      const notas = new Set<string>()
      const provas = new Set<Situacao>()
      const comNotas = (texto: string) => [texto, ...notas].join('\n\n')

      while (medida.chamadas < MAXIMO_CHAMADAS) {
        const antes = performance.now()
        const { mensagem, uso } = await modelo(mensagens, FERRAMENTAS, c.sinal)
        medida.chamadas++
        medida.ia += performance.now() - antes
        medida.entrada += uso.entrada
        medida.cache += uso.cache
        medida.saida += uso.saida
        // Devolve a mensagem inteira: o Gemini exige a assinatura que vem junto da ferramenta.
        mensagens.push(mensagem)

        const chamadas = (mensagem.tool_calls ?? []).filter((t) => t.type === 'function')
        if (chamadas.length) {
          let resultados: ResultadoFerramenta[]
          try {
            resultados = await Promise.all(chamadas.map((t) => {
              medida.ferramentas.push(t.function.name)
              return executar(t.function.name, t.function.arguments, c)
            }))
          } catch (erro) {
            // Decidido pelo codigo: sem ERP, a IA nem tem chance de arriscar um valor.
            if (erro instanceof ErroErp) return { texto: ERP_FORA }
            throw erro
          }
          const transferir = resultados.find((r) => r.transferir)?.transferir
          resultados.forEach((r, i) => {
            mensagens.push({ role: 'tool', tool_call_id: chamadas[i]!.id, content: r.dados })
            fontes.push(r.dados)
            if (r.reserva) reservas.push(r.reserva)
            if (r.anexos) anexos.push(...r.anexos)
            if (r.nota) notas.add(r.nota)
            r.provas?.forEach((p) => provas.add(p))
          })
          if (transferir) {
            // Aproveita uma resposta ja pronta (ex.: a divida); o aviso da fila vem do codigo.
            return { ...(reservas.length && { texto: comNotas(reservas.join('\n\n')) }), anexos, transferir }
          }
          if (resultados.some((r) => r.final)) return { texto: comNotas(reservas.join('\n\n')), anexos }
          continue
        }

        const texto = limpar(mensagem.content ?? '')
        const soltos = texto ? [...valoresSemOrigem(texto, fontes), ...afirmacoesSemProva(texto, provas)] : ['texto vazio']
        if (!soltos.length) {
          // Prometeu e nao chamou a ferramenta: o codigo cumpre, para ninguem esperar a toa.
          return { texto: comNotas(texto), anexos, ...(prometeAtendente(texto) && { transferir: 'outro_assunto' as const }) }
        }
        medida.bloqueados++
        if (medida.bloqueados > 1) break
        mensagens.push({
          role: 'user',
          content: '[Aviso do sistema, não é o associado] Sua resposta foi bloqueada porque citou valor, porcentagem, data ou protocolo que não veio das ferramentas, disse que algo foi pago ou que não há dívida sem uma consulta que prove, ou estava vazia. Consulte com uma ferramenta ou reescreva sem isso.',
        })
      }
      if (reservas.length) return { texto: comNotas([...new Set(reservas)].join('\n\n')), anexos }
      return { transferir: 'falha_tecnica' }
    }
  }
}

function descreverAnexo(anexo: Anexo | null, estado: string | null) {
  if (!anexo || anexo.tipo === 'comprovante') return ''
  return anexo.tipo === 'boleto'
    ? `\n[Cartão enviado: boleto ${anexo.placa}, ${anexo.competencia}]`
    : `\n[Cartão enviado: proposta de acordo em ${anexo.parcelas.length + 1} vezes, estado: ${estado}]`
}
