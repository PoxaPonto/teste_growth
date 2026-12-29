import pg from 'pg'
import { criarApp } from './app.ts'

const porta = Number(process.env.ERP_PORT ?? 3002)
const pool = new pg.Pool({ connectionString: process.env.ERP_DATABASE_URL, max: 10 })
pool.on('error', (erro) => console.error('Conexao ociosa com o banco caiu:', erro.message))

const app = criarApp(pool, { urlPublica: process.env.ERP_URL ?? `http://127.0.0.1:${porta}`, logger: true })
await app.listen({ port: porta, host: '127.0.0.1' })
