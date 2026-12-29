import Fastify from 'fastify'
import { config } from './config.ts'
import { pool } from './db/pool.ts'

const app = Fastify({ logger: true })

app.get('/api/saude', async (_req, resposta) => {
  try {
    await pool.query('SELECT 1')
    return { ok: true }
  } catch {
    return resposta.code(503).send({ ok: false })
  }
})

await app.listen({ port: config.API_PORT, host: '127.0.0.1' })
