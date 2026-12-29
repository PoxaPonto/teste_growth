import type pg from 'pg'
import { comoChat } from '../../db/papeis.ts'
import type { Anexo, Autor, Modo } from '../conversas/repositorio.ts'
import { ehSaudacao, ESPERA } from './agrupamento.ts'

export const MAXIMO_POR_MINUTO = 20

export const mensagensNoUltimoMinuto = async (tx: pg.PoolClient, conversaId: string) => (await tx.query<{ n: number }>(
  `SELECT count(*)::int AS n FROM atendimento.mensagens
   WHERE conversa_id = $1 AND autor = 'associado' AND criada_em > now() - interval '1 minute'`, [conversaId])).rows[0]!.n

export type ResultadoEnvio =
  | { ok: true; id: number; repetida: boolean }
  | { ok: false; motivo: 'identificacao_necessaria' | 'encerrada' | 'muitas_mensagens' }

/** Grava a mensagem e agenda a resposta. Nao espera a IA nem o ERP. */
export function receberMensagem(
  pool: pg.Pool, conversaId: string, clienteId: string, texto: string,
  /** Grava o anexo na mesma transacao. Nao roda em mensagem repetida ou recusada. */
  gravarAnexo?: (tx: pg.PoolClient) => Promise<Anexo>,
) {
  return comoChat(pool, conversaId, async (tx): Promise<ResultadoEnvio> => {
    // A trava na conversa coloca em ordem envios simultaneos.
    const { rows: [conversa] } = await tx.query<{ modo: Modo }>(
      'SELECT modo FROM atendimento.conversas WHERE id = $1 FOR UPDATE', [conversaId])
    const { rows: [anterior] } = await tx.query<{ id: number }>(
      'SELECT id FROM atendimento.mensagens WHERE conversa_id = $1 AND cliente_id = $2', [conversaId, clienteId])
    if (anterior) return { ok: true, id: anterior.id, repetida: true }

    const modo = conversa!.modo
    if (modo === 'identificacao') return { ok: false, motivo: 'identificacao_necessaria' }
    if (modo === 'encerrada') return { ok: false, motivo: 'encerrada' }
    if (await mensagensNoUltimoMinuto(tx, conversaId) >= MAXIMO_POR_MINUTO) return { ok: false, motivo: 'muitas_mensagens' }

    const comBot = modo === 'bot'
    const anexo = gravarAnexo ? await gravarAnexo(tx) : null
    const { rows: [nova] } = await tx.query<{ id: number }>(
      `INSERT INTO atendimento.mensagens (conversa_id, autor, texto, cliente_id, processada_em, anexo)
       VALUES ($1, 'associado', $2, $3, CASE WHEN $4 THEN NULL ELSE now() END, $5) RETURNING id`,
      [conversaId, texto, clienteId, comBot, anexo ? JSON.stringify(anexo) : null])
    if (comBot) {
      await tx.query(
        `UPDATE atendimento.conversas SET ultima_atividade = now(),
           pendente_desde = coalesce(pendente_desde, now()),
           processar_em = least(now() + $2 * interval '1 ms', coalesce(pendente_desde, now()) + $3 * interval '1 ms')
         WHERE id = $1`,
        [conversaId, ehSaudacao(texto) ? ESPERA.saudacaoMs : ESPERA.pedidoMs, ESPERA.maximoMs])
    }
    return { ok: true, id: nova!.id, repetida: false }
  })
}

export interface Mensagem {
  id: number
  autor: Autor
  texto: string
  anexo: Anexo | null
  /** Estado atual da proposta, quando o anexo e uma. */
  estado_acordo: string | null
  /** Pedido de CPF e data e as respostas. Fica fora do que a IA recebe. */
  identificacao: boolean
  criada_em: Date
}

export async function listarMensagens(db: pg.Pool | pg.PoolClient, conversaId: string, depoisDe = 0) {
  const { rows } = await db.query<Mensagem>(
    `SELECT m.id, m.autor, m.texto, m.anexo, a.estado AS estado_acordo, m.identificacao, m.criada_em
     FROM atendimento.mensagens m
     LEFT JOIN atendimento.acordos a ON a.id = (m.anexo->>'acordo_id')::uuid
     WHERE m.conversa_id = $1 AND m.id > $2 ORDER BY m.id`, [conversaId, depoisDe])
  return rows
}
