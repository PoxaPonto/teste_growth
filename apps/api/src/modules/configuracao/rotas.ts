import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { urlExterna } from '../../lib/rede.ts'
import type { SessaoPainel } from '../painel/sessao.ts'
import { NOMES_PROVEDORES, PROVEDORES } from './provedores.ts'
import type { ServicoConfiguracao } from './servico.ts'
import { listarModelos, testarConexao } from './teste-conexao.ts'

export function rotasDeConfiguracao(app: FastifyInstance, configuracao: ServicoConfiguracao, sessao: SessaoPainel) {
  const soAdmin = { preHandler: sessao.exigir('admin') }
  const comLimite = { ...soAdmin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }
  const estado = async () => ({
    atual: await configuracao.resumo(),
    provedores: NOMES_PROVEDORES.map((id) => ({ id, nome: PROVEDORES[id].nome, sugestao: PROVEDORES[id].sugestao, pede_url: PROVEDORES[id].url === null })),
  })

  app.get('/api/admin/ia', soAdmin, estado)

  app.put('/api/admin/ia', soAdmin, async (req, resposta) => {
    const corpo = z.object({
      provedor: z.enum(NOMES_PROVEDORES),
      modelo: z.string().trim().min(1).max(100).regex(/^[\w.:/@-]+$/),
      // Chaves de API nao tem espaco nem acento; isso pega colagem errada.
      chave: z.string().trim().min(16).max(500).regex(/^[\x21-\x7e]+$/).optional(),
      url_base: z.string().trim().max(300).optional(),
    }).parse(req.body)
    const url_base = corpo.provedor === 'outra' ? urlExterna(corpo.url_base ?? '') : null
    if (corpo.provedor === 'outra' && !url_base) return resposta.code(422).send({ erro: 'url_invalida' })
    if (!(await configuracao.salvar({ ...corpo, url_base }))) return resposta.code(422).send({ erro: 'chave_necessaria' })
    return estado()
  })

  app.post('/api/admin/ia/testar', comLimite, async (_req, resposta) => {
    const c = await configuracao.obterComChave()
    return c ? testarConexao(c) : resposta.code(409).send({ erro: 'nao_configurada' })
  })

  app.get('/api/admin/ia/modelos', comLimite, async (_req, resposta) => {
    const c = await configuracao.obterComChave()
    return c ? listarModelos(c) : resposta.code(409).send({ erro: 'nao_configurada' })
  })
}
