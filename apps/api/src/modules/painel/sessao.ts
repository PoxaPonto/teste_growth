import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'

export type Papel = 'atendente' | 'admin'
const COOKIE = 'sessao_painel'
const DURACAO_HORAS = 8
const hash = (v: string) => createHash('sha256').update(v).digest()

/** Login simples: uma senha por papel, vinda do .env. */
export function criarSessaoPainel(pool: pg.Pool, senhas: Record<Papel, string>) {
  async function papelAtual(req: FastifyRequest): Promise<Papel | null> {
    const token = req.cookies[COOKIE]
    if (!token) return null
    const { rows } = await pool.query<{ papel: Papel }>(
      'SELECT papel FROM atendimento.sessoes_painel WHERE token_hash = $1 AND expira_em > now()', [hash(token)])
    return rows[0]?.papel ?? null
  }

  return {
    exigir: (papel: Papel) => async (req: FastifyRequest, resposta: FastifyReply) => {
      const atual = await papelAtual(req)
      if (!atual) return resposta.code(401).send({ erro: 'login_necessario' })
      if (atual !== papel) return resposta.code(403).send({ erro: 'sem_permissao' })
    },

    rotas(app: FastifyInstance) {
      app.post('/api/painel/entrar', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, resposta) => {
        const { papel, senha } = z.object({ papel: z.enum(['atendente', 'admin']), senha: z.string().max(200) }).parse(req.body)
        if (!timingSafeEqual(hash(senha), hash(senhas[papel]))) return resposta.code(401).send({ erro: 'senha_incorreta' })
        const token = randomBytes(32).toString('base64url')
        await pool.query('DELETE FROM atendimento.sessoes_painel WHERE expira_em < now()')
        await pool.query(
          'INSERT INTO atendimento.sessoes_painel VALUES ($1, $2, now() + $3 * interval \'1 hour\')', [hash(token), papel, DURACAO_HORAS])
        resposta.setCookie(COOKIE, token, {
          path: '/api', httpOnly: true, sameSite: 'strict', secure: 'auto', maxAge: DURACAO_HORAS * 3600,
        })
        return { papel }
      })
      app.get('/api/painel/sessao', async (req) => ({ papel: await papelAtual(req) }))
      app.post('/api/painel/sair', async (req, resposta) => {
        const token = req.cookies[COOKIE]
        if (token) await pool.query('DELETE FROM atendimento.sessoes_painel WHERE token_hash = $1', [hash(token)])
        resposta.clearCookie(COOKIE, { path: '/api' })
        return { papel: null }
      })
    },
  }
}
export type SessaoPainel = ReturnType<typeof criarSessaoPainel>
