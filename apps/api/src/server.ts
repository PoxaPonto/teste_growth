import { criarApp } from './app.ts'
import { config } from './config.ts'
import { pool } from './db/pool.ts'
import { criarClienteErp } from './erp/cliente.ts'
import { criarWorker } from './modules/mensagens/worker.ts'

const app = await criarApp({
  pool, erp: criarClienteErp(config.ERP_URL), chaveMestra: config.MASTER_KEY, logger: true,
})

const worker = criarWorker(pool, {
  // Provisorio: o agente de IA entra na etapa do agente.
  responder: async () => ({ texto: 'Recebi sua mensagem. O assistente ainda está em construção.' }),
  aoFalhar: (erro, conversaId) => app.log.error({ err: erro, conversaId }, 'falha ao processar conversa'),
})

await app.listen({ port: config.API_PORT, host: '127.0.0.1' })
worker.iniciar()

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, async () => {
    await app.close()
    await worker.parar()
    await pool.end()
  })
}
