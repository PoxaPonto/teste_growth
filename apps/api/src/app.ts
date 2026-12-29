import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyServerOptions } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import type { ClienteErp } from './erp/cliente.ts'
import { criarServicoAcordos } from './modules/acordos/servico.ts'
import { criarFerramentas } from './modules/agente/ferramentas.ts'
import { rotasDoAtendente } from './modules/atendimento/rotas.ts'
import { TIPOS_ACEITOS } from './modules/comprovantes/servico.ts'
import { criarServicoCobranca } from './modules/cobranca/servico.ts'
import { rotasDeConfiguracao } from './modules/configuracao/rotas.ts'
import { criarServicoConfiguracao } from './modules/configuracao/servico.ts'
import { rotasDoAssociado } from './modules/conversas/rotas.ts'
import { rotasDeDemonstracao } from './modules/demonstracao/rotas.ts'
import { criarIdentificacaoNoChat } from './modules/identidade/conversa.ts'
import { criarServicoIdentidade } from './modules/identidade/servico.ts'
import { calcularMetricas } from './modules/metricas/servico.ts'
import { criarSessaoPainel, type Papel } from './modules/painel/sessao.ts'

interface Dependencias {
  pool: pg.Pool
  erp: ClienteErp
  chaveMestra: string
  senhas: Record<Papel, string>
  logger?: FastifyServerOptions['logger']
  /** URL do simulador. Ausente: a area de teste nao existe. */
  demonstracao?: string | undefined
}

/** Servicos compartilhados pela API, pelo agente e pelos evals. */
export function criarServicos({ pool, erp, chaveMestra, aoFalhar }: Pick<Dependencias, 'pool' | 'erp' | 'chaveMestra'> & { aoFalhar?: (erro: unknown) => void }) {
  const cobranca = criarServicoCobranca(pool, erp)
  const acordos = criarServicoAcordos(pool, erp, cobranca)
  return {
    cobranca,
    acordos,
    executarFerramenta: criarFerramentas(cobranca, acordos),
    // Confirmou quem e: ja adianta a consulta da divida.
    identificacao: criarIdentificacaoNoChat(
      pool, criarServicoIdentidade(pool, erp, chaveMestra), chaveMestra, cobranca.prepararDivida, aoFalhar),
    configuracao: criarServicoConfiguracao(pool, chaveMestra),
  }
}
export type Servicos = ReturnType<typeof criarServicos>

export async function criarApp({ pool, senhas, servicos, logger = false, demonstracao }: Pick<Dependencias, 'pool' | 'senhas' | 'logger' | 'demonstracao'> & { servicos: Servicos }) {
  // So um proxy na propria maquina pode dizer qual e o IP e o protocolo de quem chamou. Sem isso,
  // todos dividiriam o mesmo limite de login, e o cookie sairia sem `Secure` atras de HTTPS.
  const app = Fastify({ logger, bodyLimit: 16 * 1024, trustProxy: 'loopback' })

  app.setErrorHandler((erro, req, resposta) => {
    if (erro instanceof z.ZodError) {
      return resposta.code(400).send({ erro: 'requisicao_invalida', campos: erro.issues.map((i) => i.path.join('.')) })
    }
    const codigo = (erro as { statusCode?: number }).statusCode ?? 500
    if (codigo >= 500) req.log.error(erro)
    const nome = codigo === 429 ? 'muitas_requisicoes' : codigo === 413 ? 'arquivo_grande' : codigo < 500 ? 'requisicao_invalida' : 'erro_interno'
    return resposta.code(codigo).send({ erro: nome })
  })

  // Imagem crua, sem formulario. O limite de 5 MB vale so na rota de comprovantes.
  app.addContentTypeParser(TIPOS_ACEITOS, { parseAs: 'buffer' }, (_req, corpo, pronto) => pronto(null, corpo))
  await app.register(cookie)
  // Teto por IP, folgado porque muitos celulares podem sair pelo mesmo. O limite de cada
  // conversa fica em conversas/rotas.ts; login e conversa nova tem limites proprios, menores.
  await app.register(rateLimit, { max: 3000, timeWindow: '1 minute' })

  // Valem para toda resposta, inclusive erros. Uma rota pode definir valores proprios, como a de imagens.
  app.addHook('onSend', async (_req, resposta) => {
    const padrao = {
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
      // O leitor de PDF do navegador nao abre com `default-src 'none'`.
      'content-security-policy': resposta.getHeader('content-type') === 'application/pdf' ? "frame-ancestors 'none'" : "default-src 'none'; frame-ancestors 'none'",
    }
    for (const [nome, valor] of Object.entries(padrao)) if (!resposta.hasHeader(nome)) resposta.header(nome, valor)
  })

  app.get('/api/saude', async (_req, resposta) => {
    try {
      await pool.query('SELECT 1')
      return { ok: true }
    } catch {
      return resposta.code(503).send({ ok: false })
    }
  })

  const sessao = criarSessaoPainel(pool, senhas)
  sessao.rotas(app)
  rotasDoAtendente(app, pool, servicos.cobranca, sessao)
  rotasDeConfiguracao(app, servicos.configuracao, sessao)
  app.get('/api/admin/metricas', { preHandler: sessao.exigir('admin') }, (req) => {
    const { dias } = z.object({ dias: z.coerce.number().int().min(1).max(90).default(7) }).parse(req.query)
    return calcularMetricas(pool, dias)
  })
  if (demonstracao) rotasDeDemonstracao(app, pool, demonstracao, sessao)
  rotasDoAssociado(app, { pool, ...servicos })
  return app
}
