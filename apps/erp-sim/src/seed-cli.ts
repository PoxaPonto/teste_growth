import pg from 'pg'
import { ASSOCIADOS, semear } from './seed.ts'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
try {
  const { rows } = await pool.query('SELECT 1 FROM erp.associados LIMIT 1')
  if (process.argv.includes('--se-vazio') && rows.length) {
    console.log('Dados do ERP mantidos. Para recriar: npm run seed')
  } else {
    await semear(pool)
    console.log(`ERP com ${ASSOCIADOS.length} associados ficticios.`)
  }
} finally {
  await pool.end()
}
