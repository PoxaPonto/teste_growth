import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyServerOptions } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import type { ClienteErp } from './erp/cliente.ts'
import { rotasDoAssociado } from './modules/conversas/rotas.ts'
import { criarServicoIdentidade } from './modules/identidade/servico.ts'

interface Dependencias {
  pool: pg.Pool
  erp: ClienteErp
  chaveMestra: string
  logger?: FastifyServerOptions['logger']
}

export async function criarApp({ pool, erp, chaveMestra, logger = false }: Dependencias) {
  const app = Fastify({ logger, bodyLimit: 16 * 1024 })

  app.setErrorHandler((erro, req, resposta) => {
    if (erro instanceof z.ZodError) {
      return resposta.code(400).send({ erro: 'requisicao_invalida', campos: erro.issues.map((i) => i.path.join('.')) })
    }
    const codigo = (erro as { statusCode?: number }).statusCode ?? 500
    if (codigo >= 500) req.log.error(erro)
    const nome = codigo === 429 ? 'muitas_requisicoes' : codigo < 500 ? 'requisicao_invalida' : 'erro_interno'
    return resposta.code(codigo).send({ erro: nome })
  })

  await app.register(cookie)
  // Limite por IP. A tela consulta a conversa a cada segundo.
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' })

  app.get('/api/saude', async (_req, resposta) => {
    try {
      await pool.query('SELECT 1')
      return { ok: true }
    } catch {
      return resposta.code(503).send({ ok: false })
    }
  })

  rotasDoAssociado(app, { pool, identidade: criarServicoIdentidade(pool, erp, chaveMestra) })
  return app
}
