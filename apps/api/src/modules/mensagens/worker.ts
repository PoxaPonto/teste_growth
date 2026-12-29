import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'
import { publicar, transferirParaHumano, type Anexo, type MotivoFila } from '../conversas/repositorio.ts'
import { listarMensagens, type Mensagem } from './servico.ts'

export interface Contexto {
  conversaId: string
  associadoId: number
  veiculos: { placa: string; modelo: string }[]
  /** Conversa ate aqui, sem a identificacao e com as pendentes no fim. */
  historico: Mensagem[]
  pendentes: Mensagem[]
  /** Dispara quando o tempo do turno acaba. */
  sinal: AbortSignal
  /** Publica um aviso de espera, se a conversa ainda for deste turno. */
  avisar: (texto: string) => Promise<void>
}
export interface Resposta {
  texto?: string
  /** Cartoes publicados depois do texto. */
  anexos?: Anexo[]
  transferir?: MotivoFila
  /** Algo ja foi alterado fora daqui (ex.: acordo criado): o turno nao pode ser refeito. */
  teveEfeito?: boolean
}
export type Responder = (contexto: Contexto) => Promise<Resposta>

interface Opcoes {
  responder: Responder
  intervaloMs?: number
  /** Consulta acima de 2 minutos vai para um humano. */
  limiteTurnoMs?: number
  simultaneas?: number
  aoFalhar?: (erro: unknown, conversaId: string) => void
}
interface Turno { id: string; associado_id: number; veiculos: Contexto['veiculos']; lease_token: string }

/** Pega conversas com mensagens pendentes e responde uma vez por grupo. */
export function criarWorker(pool: pg.Pool, opcoes: Opcoes) {
  const { responder, intervaloMs = 200, limiteTurnoMs = 120_000, simultaneas = 10, aoFalhar } = opcoes
  const ativos = new Set<Promise<void>>()
  let temporizador: NodeJS.Timeout | undefined
  let parado = true

  // processar_em so e limpo no fim: se o processo cair, o lease vence e outro assume.
  const reservar = async (quantidade: number) => (await pool.query<Turno>(
    `UPDATE atendimento.conversas SET lease_token = gen_random_uuid(),
       lease_ate = now() + $2 * interval '1 ms'
     WHERE id IN (
       SELECT id FROM atendimento.conversas
       WHERE modo = 'bot' AND processar_em <= now() AND (lease_ate IS NULL OR lease_ate < now())
       ORDER BY processar_em LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, associado_id, veiculos, lease_token`, [quantidade, limiteTurnoMs + 30_000])).rows

  /** Roda `fazer` so se este turno ainda for o dono da conversa. */
  const seDono = (turno: Turno, fazer: (tx: pg.PoolClient) => Promise<boolean>) => emTransacao(pool, async (tx) => {
    const { rowCount } = await tx.query(
      `SELECT 1 FROM atendimento.conversas WHERE id = $1 AND lease_token = $2 AND modo = 'bot' FOR UPDATE`,
      [turno.id, turno.lease_token])
    return rowCount ? fazer(tx) : true
  })

  /** Devolve false quando chegou mensagem nova e vale refazer a resposta. */
  const publicarResposta = (turno: Turno, resposta: Resposta, ate: number, podeRefazer: boolean) =>
    seDono(turno, async (tx) => {
      const { rowCount: novas } = await tx.query(
        `SELECT 1 FROM atendimento.mensagens
         WHERE conversa_id = $1 AND processada_em IS NULL AND id > $2 LIMIT 1`, [turno.id, ate])
      if (novas && podeRefazer && !resposta.teveEfeito && !resposta.transferir) return false
      const [primeiro, ...demais] = resposta.anexos ?? []
      // O primeiro cartao vai junto do texto.
      if (resposta.texto || primeiro) await publicar(tx, turno.id, 'bot', resposta.texto ?? '', primeiro)
      for (const anexo of demais) await publicar(tx, turno.id, 'bot', '', anexo)
      if (resposta.transferir) {
        await transferirParaHumano(tx, turno.id, resposta.transferir)
        return true
      }
      await tx.query(
        `UPDATE atendimento.mensagens SET processada_em = now()
         WHERE conversa_id = $1 AND processada_em IS NULL AND id <= $2`, [turno.id, ate])
      await tx.query(
        `UPDATE atendimento.conversas SET lease_token = NULL, lease_ate = NULL,
           processar_em = CASE WHEN $2 THEN now() END, pendente_desde = CASE WHEN $2 THEN now() END
         WHERE id = $1`, [turno.id, Boolean(novas)])
      return true
    })

  async function responderTurno(turno: Turno, sinal: AbortSignal) {
    for (const podeRefazer of [true, false]) {
      const todas = (await listarMensagens(pool, turno.id)).filter((m) => !m.identificacao)
      const { rows } = await pool.query<{ id: number }>(
        'SELECT id FROM atendimento.mensagens WHERE conversa_id = $1 AND processada_em IS NULL', [turno.id])
      const ids = new Set(rows.map((r) => r.id))
      const pendentes = todas.filter((m) => ids.has(m.id))
      // Um pedido feito antes da verificacao vem depois da saudacao.
      const historico = [...todas.filter((m) => !ids.has(m.id)), ...pendentes]
      const resposta: Resposta = pendentes.length
        ? await responder({
          conversaId: turno.id, associadoId: turno.associado_id, veiculos: turno.veiculos, historico, pendentes, sinal,
          avisar: async (texto) => {
            await seDono(turno, async (tx) => { await publicar(tx, turno.id, 'sistema', texto); return true }).catch(() => {})
          },
        })
        : {}
      if (sinal.aborted) return
      if (pendentes.length && !resposta.texto && !resposta.transferir) throw new Error('Turno sem resposta')
      if (await publicarResposta(turno, resposta, pendentes.at(-1)?.id ?? 0, podeRefazer)) return
    }
  }

  async function processar(turno: Turno) {
    const controle = new AbortController()
    let relogio: NodeJS.Timeout | undefined
    const limite = new Promise<'demora'>((ok) => {
      relogio = setTimeout(() => { controle.abort(); ok('demora') }, limiteTurnoMs)
    })
    try {
      const trabalho = responderTurno(turno, controle.signal)
      // Se o tempo acabar antes, um erro tardio do trabalho ja nao interessa.
      trabalho.catch(() => {})
      if (await Promise.race([trabalho, limite]) === 'demora') {
        await seDono(turno, (tx) => transferirParaHumano(tx, turno.id, 'demora'))
      }
    } catch (erro) {
      aoFalhar?.(erro, turno.id)
      await seDono(turno, (tx) => transferirParaHumano(tx, turno.id, 'falha_tecnica'))
    } finally {
      clearTimeout(relogio)
    }
  }

  async function ciclo() {
    try {
      const vagas = simultaneas - ativos.size
      if (vagas > 0) {
        for (const turno of await reservar(vagas)) {
          const p: Promise<void> = processar(turno)
            .catch((erro) => aoFalhar?.(erro, turno.id))
            .finally(() => ativos.delete(p))
          ativos.add(p)
        }
      }
    } catch (erro) {
      // Banco fora: tenta de novo no proximo ciclo.
      aoFalhar?.(erro, '-')
    }
    if (!parado) temporizador = setTimeout(rodar, intervaloMs)
  }
  let atual: Promise<void> = Promise.resolve()
  const rodar = () => { atual = ciclo() }

  return {
    iniciar() {
      if (!parado) return
      parado = false
      rodar()
    },
    async parar() {
      parado = true
      clearTimeout(temporizador)
      await atual
      await Promise.all(ativos)
    },
  }
}
