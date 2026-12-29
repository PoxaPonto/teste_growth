import type pg from 'pg'

/**
 * So enxerga acordos feitos por este sistema: o ERP nao oferece consulta de acordos.
 * Um envio em curso ou incerto tambem conta, pois pode ter sido gravado no ERP.
 */
export async function temAcordoAtivo(db: pg.Pool | pg.PoolClient, associadoId: number) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM atendimento.acordos
     WHERE associado_id = $1 AND estado IN ('enviando', 'criado', 'incerto') LIMIT 1`, [associadoId])
  return rowCount === 1
}
