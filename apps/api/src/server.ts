import { criarApp, criarServicos } from './app.ts'
import { config } from './config.ts'
import { pool } from './db/pool.ts'
import { criarClienteErp } from './erp/cliente.ts'
import { criarAgente } from './modules/agente/agente.ts'
import { criarModelo } from './modules/agente/modelo.ts'
import { apagarAntigos } from './modules/retencao/servico.ts'
import { criarWorker } from './modules/mensagens/worker.ts'

const servicos = criarServicos({
  pool, erp: criarClienteErp(config.ERP_URL), chaveMestra: config.MASTER_KEY,
  aoFalhar: (erro) => app.log.error({ err: erro }, 'falha ao confirmar identidade'),
})
const app = await criarApp({
  pool, servicos, logger: true, demonstracao: config.MODO_DEMONSTRACAO ? config.ERP_URL : undefined,
  senhas: { atendente: config.ATENDENTE_SENHA, admin: config.ADMIN_SENHA },
})

async function recuperarAcordos() {
  try {
    const interrompidos = await servicos.acordos.recuperarInterrompidos()
    if (interrompidos) app.log.warn({ interrompidos }, 'acordos interrompidos marcados como incertos')
  } catch (erro) {
    app.log.error({ err: erro }, 'falha ao recuperar acordos')
  }
}
await recuperarAcordos()
setInterval(recuperarAcordos, 30_000).unref()
setInterval(() => servicos.identificacao.limparAbandonados().catch((erro) => app.log.error({ err: erro }, 'falha ao limpar CPFs')), 60_000).unref()

async function limpar() {
  try {
    const apagados = await apagarAntigos(pool, { conversasDias: config.GUARDAR_CONVERSAS_DIAS, comprovantesDias: config.GUARDAR_COMPROVANTES_DIAS })
    if (apagados.conversas || apagados.comprovantes) app.log.info(apagados, 'dados fora do prazo apagados')
  } catch (erro) {
    app.log.error({ err: erro }, 'falha ao apagar dados antigos')
  }
}
void limpar()
setInterval(limpar, 60 * 60_000).unref()

const worker = criarWorker(pool, {
  responder: criarAgente({
    pool, criarModelo, executar: servicos.executarFerramenta, obterConfig: servicos.configuracao.obterComChave,
  }),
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
