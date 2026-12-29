import type pg from 'pg'
import { emTransacao } from './transacao.ts'

type Fazer<T> = (tx: pg.PoolClient) => Promise<T>

/**
 * Transacao com o papel do associado: o banco so mostra a conversa informada (migration 014).
 * O papel e o valor somem no fim da transacao, entao a conexao volta limpa para o pool.
 */
export const comoChat = <T>(pool: pg.Pool, conversaId: string, fazer: Fazer<T>) => emTransacao(pool, async (tx) => {
  await tx.query("SELECT set_config('role', 'growth_chat', true), set_config('app.conversa_id', $1, true)", [conversaId])
  return fazer(tx)
})

/** Transacao com o papel do atendente: so conversas que passaram para humano. */
export const comoAtendente = <T>(pool: pg.Pool, fazer: Fazer<T>) => emTransacao(pool, async (tx) => {
  await tx.query("SELECT set_config('role', 'growth_atendente', true)")
  return fazer(tx)
})
