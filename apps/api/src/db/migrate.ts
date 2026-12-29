import pg from 'pg'
import { migrar } from './migrar.ts'

// Roda como dono do banco. A API e o ERP entram com usuarios proprios, sem poder de administrador.
const { DATABASE_URL, API_DATABASE_URL, ERP_DATABASE_URL } = process.env
if (!DATABASE_URL || !API_DATABASE_URL || !ERP_DATABASE_URL) throw new Error('Faltam enderecos do banco no .env. Rode: npm run setup')

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 })
try {
  await migrar(pool, console.log)
  for (const endereco of [API_DATABASE_URL, ERP_DATABASE_URL]) {
    const { username, password } = new URL(endereco)
    if (!['growth_api', 'growth_erp'].includes(username) || !password) throw new Error('Usuario do banco invalido no .env. Rode: npm run setup')
    await pool.query(`ALTER ROLE ${pg.escapeIdentifier(username)} PASSWORD ${pg.escapeLiteral(decodeURIComponent(password))}`)
  }
  console.log('Banco atualizado.')
} finally {
  await pool.end()
}
