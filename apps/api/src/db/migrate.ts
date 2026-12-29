import { migrar } from './migrar.ts'
import { pool } from './pool.ts'

try {
  await migrar(pool, console.log)
  console.log('Banco atualizado.')
} finally {
  await pool.end()
}
