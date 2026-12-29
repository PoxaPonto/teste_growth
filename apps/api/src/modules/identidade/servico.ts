import { createHmac, hkdfSync } from 'node:crypto'
import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'
import { ErroErp, type Associado, type ClienteErp } from '../../erp/cliente.ts'
import { encerrarNaTransacao, publicar, transferirParaHumano, type Modo } from '../conversas/repositorio.ts'

export const MAXIMO_ERROS = 3
/** Atendimentos abertos ao mesmo tempo para um CPF nao confirmado. Sem isso, um CPF bloqueado encheria a fila. */
const MAXIMO_NA_FILA = 3
const AVISO_FILA_CHEIA = 'Já há atendimentos abertos para este CPF. Aguarde o atendente em uma das conversas anteriores ou ligue para a associação.'
/**
 * Duracao do 1o, 2o e demais bloqueios do mesmo CPF. Com um bloqueio fixo de 15 minutos, daria para
 * testar centenas de datas de nascimento por dia.
 */
const DURACOES = ['15 minutes', '1 hour', '24 hours']
/** Erros sem bloqueio somem depois disto. Curto demais, bastaria errar duas vezes e esperar. */
const VALIDADE_ERROS = '24 hours'
/** Sem erros por este tempo, o proximo bloqueio volta a ser o mais curto. Igual ao prazo em retencao. */
const VALIDADE_BLOQUEIOS = '30 days'

export type ResultadoIdentidade =
  | { resultado: 'verificado'; nome: string; associadoId: number }
  | { resultado: 'nao_confere'; tentativas_restantes: number }
  | { resultado: 'bloqueado' }
  | { resultado: 'indisponivel' }

export interface Tentativa {
  conversaId: string
  tentativaId: string
  /** 11 digitos, ja validados. */
  cpf: string
  nascimento: string
}

interface Estado { modo: Modo; associado_id: number | null; associado_nome: string | null; erros_identidade: number }

export function criarServicoIdentidade(pool: pg.Pool, erp: Pick<ClienteErp, 'buscarAssociado'>, chaveMestra: string) {
  const chaveCpf = Buffer.from(hkdfSync('sha256', Buffer.from(chaveMestra, 'hex'), '', 'cpf', 32))
  const hashCpf = (cpf: string) => createHmac('sha256', chaveCpf).update(cpf).digest()
  // Reenvio que chega enquanto a primeira tentativa ainda espera o ERP.
  const emAndamento = new Map<string, Promise<ResultadoIdentidade>>()

  const travarConversa = async (tx: pg.PoolClient, id: string) =>
    (await tx.query<Estado>(
      'SELECT modo, associado_id, associado_nome, erros_identidade FROM atendimento.conversas WHERE id = $1 FOR UPDATE', [id])).rows[0]!

  /** Se a conversa ja saiu da identificacao, o estado atual e a resposta. */
  const respostaPorEstado = (c: Estado): ResultadoIdentidade | null =>
    c.modo === 'identificacao' ? null
      : c.modo === 'bot' ? { resultado: 'verificado', nome: c.associado_nome!, associadoId: c.associado_id! }
        : { resultado: 'bloqueado' }

  const guardar = (tx: pg.PoolClient, t: Tentativa, r: ResultadoIdentidade) => tx.query(
    'UPDATE atendimento.tentativas_identidade SET resultado = $3 WHERE conversa_id = $1 AND id = $2',
    [t.conversaId, t.tentativaId, JSON.stringify(r)])

  async function bloquear(tx: pg.PoolClient, t: Tentativa): Promise<ResultadoIdentidade> {
    // Tentativas simultaneas chegam aqui juntas: so a primeira comeca o bloqueio.
    await tx.query(
      `UPDATE atendimento.erros_cpf SET bloqueios = bloqueios + 1, atualizado_em = now(),
         bloqueado_ate = now() + ($3::text[])[least(bloqueios + 1, cardinality($3::text[]))]::interval
       WHERE cpf_hash = $1 AND erros >= $2 AND bloqueado_ate IS NULL`, [hashCpf(t.cpf), MAXIMO_ERROS, DURACOES])
    // Uma conta por vez para o mesmo CPF, senao conversas simultaneas passariam juntas do limite.
    await tx.query('SELECT pg_advisory_xact_lock($1, $2)', [7302, hashCpf(t.cpf).readInt32BE()])
    const { rows: [abertas] } = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM atendimento.conversas WHERE cpf_nao_verificado = $1 AND modo IN ('fila', 'humano')", [t.cpf])
    if (abertas!.n >= MAXIMO_NA_FILA) await encerrarNaTransacao(tx, t.conversaId, AVISO_FILA_CHEIA)
    else await transferirParaHumano(tx, t.conversaId, 'verificacao_bloqueada', t.cpf)
    const r = { resultado: 'bloqueado' } as const
    await guardar(tx, t, r)
    return r
  }

  /**
   * Conta o erro ANTES de consultar o ERP e desfaz se der certo. Assim, tentativas
   * simultaneas nao passam do limite.
   */
  const reservar = (t: Tentativa) => emTransacao(pool, async (tx): Promise<ResultadoIdentidade | null> => {
    const conversa = await travarConversa(tx, t.conversaId)
    const { rows: [anterior] } = await tx.query<{ resultado: ResultadoIdentidade | null }>(
      'SELECT resultado FROM atendimento.tentativas_identidade WHERE conversa_id = $1 AND id = $2', [t.conversaId, t.tentativaId])
    if (anterior?.resultado) return anterior.resultado
    const pronta = respostaPorEstado(conversa)
    if (pronta) return pronta
    await tx.query(
      'INSERT INTO atendimento.tentativas_identidade (conversa_id, id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [t.conversaId, t.tentativaId])

    const { rows: [cpf] } = await tx.query<{ erros: number }>(
      `INSERT INTO atendimento.erros_cpf AS e (cpf_hash) VALUES ($1)
       ON CONFLICT (cpf_hash) DO UPDATE SET
         erros = CASE WHEN e.bloqueado_ate <= now() OR (e.bloqueado_ate IS NULL AND e.atualizado_em < now() - $2::interval)
           THEN 0 ELSE e.erros END,
         bloqueios = CASE WHEN e.atualizado_em < now() - $3::interval THEN 0 ELSE e.bloqueios END,
         bloqueado_ate = CASE WHEN e.bloqueado_ate > now() THEN e.bloqueado_ate END
       RETURNING erros`, [hashCpf(t.cpf), VALIDADE_ERROS, VALIDADE_BLOQUEIOS])
    if (cpf!.erros >= MAXIMO_ERROS || conversa.erros_identidade >= MAXIMO_ERROS) return bloquear(tx, t)
    await somarErro(tx, t, 1)
    return null
  })

  async function somarErro(tx: pg.PoolClient, t: Tentativa, n: 1 | -1) {
    await tx.query('UPDATE atendimento.conversas SET erros_identidade = greatest(0, erros_identidade + $2), ultima_atividade = now() WHERE id = $1', [t.conversaId, n])
    await tx.query('UPDATE atendimento.erros_cpf SET erros = greatest(0, erros + $2), atualizado_em = now() WHERE cpf_hash = $1', [hashCpf(t.cpf), n])
  }

  const concluir = (t: Tentativa, associado: Associado | null) => emTransacao(pool, async (tx): Promise<ResultadoIdentidade> => {
    const conversa = await travarConversa(tx, t.conversaId)
    const pronta = respostaPorEstado(conversa)
    if (pronta) return pronta

    if (associado && associado.data_nascimento === t.nascimento) {
      await tx.query('DELETE FROM atendimento.erros_cpf WHERE cpf_hash = $1', [hashCpf(t.cpf)])
      await tx.query(
        `UPDATE atendimento.conversas SET modo = 'bot', associado_id = $2, associado_nome = $3, veiculos = $4,
           verificada_em = now(), ultima_atividade = now(), cpf_informado = NULL, verificando_desde = NULL,
           erros_identidade = greatest(0, erros_identidade - 1) WHERE id = $1`, [t.conversaId, associado.id, associado.nome, JSON.stringify(associado.veiculos)])
      const primeiroNome = associado.nome.split(' ')[0]
      const { rowCount: temPedido } = await tx.query(
        `UPDATE atendimento.conversas SET pendente_desde = now(), processar_em = now()
         WHERE id = $1 AND EXISTS (SELECT 1 FROM atendimento.mensagens WHERE conversa_id = $1 AND processada_em IS NULL)`, [t.conversaId])
      await publicar(tx, t.conversaId, 'bot',
        `Olá, ${primeiroNome}! Seus dados foram confirmados. ${temPedido ? 'Já vou ver o seu pedido.' : 'Como posso ajudar?'}`)
      const r = { resultado: 'verificado', nome: associado.nome, associadoId: associado.id } as const
      await guardar(tx, t, r)
      return r
    }

    const { rows: [cpf] } = await tx.query<{ erros: number }>(
      'SELECT erros FROM atendimento.erros_cpf WHERE cpf_hash = $1', [hashCpf(t.cpf)])
    const restantes = MAXIMO_ERROS - Math.max(cpf?.erros ?? 0, conversa.erros_identidade)
    if (restantes <= 0) return bloquear(tx, t)
    // Mesma resposta para CPF inexistente e para data errada.
    const r = { resultado: 'nao_confere', tentativas_restantes: restantes } as const
    await guardar(tx, t, r)
    return r
  })

  async function executar(t: Tentativa): Promise<ResultadoIdentidade> {
    const pronta = await reservar(t)
    if (pronta) return pronta
    let associado: Associado | null
    try {
      associado = await erp.buscarAssociado(t.cpf)
    } catch (erro) {
      // Falha do ERP nao e culpa do associado: devolve a tentativa.
      await emTransacao(pool, async (tx) => {
        await travarConversa(tx, t.conversaId)
        await somarErro(tx, t, -1)
      })
      if (erro instanceof ErroErp) return { resultado: 'indisponivel' }
      throw erro
    }
    return concluir(t, associado)
  }

  return {
    verificar(t: Tentativa): Promise<ResultadoIdentidade> {
      const chave = `${t.conversaId}:${t.tentativaId}`
      const atual = emAndamento.get(chave)
      if (atual) return atual
      const promessa = executar(t).finally(() => emAndamento.delete(chave))
      emAndamento.set(chave, promessa)
      return promessa
    },
  }
}
export type ServicoIdentidade = ReturnType<typeof criarServicoIdentidade>
