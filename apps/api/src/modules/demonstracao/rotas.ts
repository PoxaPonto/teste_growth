import type { FastifyInstance } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import { emTransacao } from '../../db/transacao.ts'
import type { SessaoPainel } from '../painel/sessao.ts'

const esquema = z.array(z.object({
  nome: z.string(), cpf: z.string(), nascimento: z.string(), cenario: z.string(), frase: z.string(),
}))

/**
 * Dados ficticios para quem avalia. So existe com MODO_DEMONSTRACAO=true e fala apenas com
 * as rotas do simulador, que um ERP de verdade nao tem.
 */
export function rotasDeDemonstracao(app: FastifyInstance, pool: pg.Pool, urlSimulador: string, sessao: SessaoPainel) {
  const simulador = async (caminho: string, method = 'GET') => {
    const r = await fetch(urlSimulador + caminho, { method, signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error(`simulador respondeu ${r.status}`)
    return r.json()
  }

  app.get('/api/demonstracao', async () => ({ associados: esquema.parse(await simulador('/_simulador/associados')) }))

  /** Volta tudo ao inicio. A configuracao da IA e o login do painel ficam. */
  app.post('/api/demonstracao/recomecar', {
    // Apaga conversas de todos e libera CPFs bloqueados, entao nao pode ficar aberto a quem visita o chat.
    preHandler: sessao.exigir('admin'), config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
  }, async (req) => {
    // O corpo em JSON impede que outro site dispare isto pelo navegador.
    z.object({ confirmar: z.literal(true) }).parse(req.body)
    await simulador('/_simulador/reiniciar', 'POST')
    await emTransacao(pool, async (tx) => {
      for (const tabela of ['conversas', 'acordos', 'documentos', 'erros_cpf']) await tx.query(`DELETE FROM atendimento.${tabela}`)
    })
    return { ok: true }
  })
}
