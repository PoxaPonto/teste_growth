import type pg from 'pg'

export async function emTransacao<T>(pool: pg.Pool, fazer: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const tx = await pool.connect()
  try {
    await tx.query('BEGIN')
    const resultado = await fazer(tx)
    await tx.query('COMMIT')
    return resultado
  } catch (erro) {
    await tx.query('ROLLBACK').catch(() => {})
    throw erro
  } finally {
    tx.release()
  }
}
