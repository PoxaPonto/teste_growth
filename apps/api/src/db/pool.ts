import pg from 'pg'
import { config } from '../config.ts'

export const pool = new pg.Pool({
  connectionString: config.API_DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 3000,
})

// Uma conexao ociosa que cai nao pode derrubar o processo.
pool.on('error', (erro) => console.error('Conexao ociosa com o banco caiu:', erro.message))
