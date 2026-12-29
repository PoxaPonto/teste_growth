import type { FastifyInstance } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import { ErroErp } from '../../erp/cliente.ts'
import type { ServicoCobranca } from '../cobranca/servico.ts'
import { comoAtendente } from '../../db/papeis.ts'
import { buscarComprovante, enviarComprovante } from '../comprovantes/servico.ts'
import type { SessaoPainel } from '../painel/sessao.ts'
import { criarServicoAtendimento } from './servico.ts'

export function rotasDoAtendente(app: FastifyInstance, pool: pg.Pool, cobranca: ServicoCobranca, sessao: SessaoPainel) {
  const atendimento = criarServicoAtendimento(pool)
  const id = z.object({ id: z.uuid() })
  const base = '/api/atendente/conversas'

  app.register(async (painel) => {
    painel.addHook('preHandler', sessao.exigir('atendente'))

    painel.get(base, () => atendimento.listar())

    painel.get(`${base}/:id`, async (req, resposta) =>
      (await atendimento.abrir(id.parse(req.params).id)) ?? resposta.code(404).send({ erro: 'nao_encontrado' }))

    // Separada porque o ERP demora: a conversa abre na hora e a divida chega depois.
    painel.get(`${base}/:id/divida`, async (req, resposta) => {
      const c = await atendimento.detalhe(id.parse(req.params).id)
      // Sem verificacao, nem o atendente ve dados por aqui.
      if (!c?.associado_id) return resposta.code(404).send({ erro: 'nao_encontrado' })
      try {
        return await cobranca.consultarDivida(c.associado_id)
      } catch (erro) {
        if (erro instanceof ErroErp) return resposta.code(503).send({ erro: 'erp_indisponivel' })
        throw erro
      }
    })

    painel.get(`${base}/:id/comprovantes/:comprovante`, async (req, resposta) => {
      const p = z.object({ id: z.uuid(), comprovante: z.uuid() }).parse(req.params)
      // Conversa que nao passou para humano nao aparece para este papel.
      return enviarComprovante(await comoAtendente(pool, (tx) => buscarComprovante(tx, p.id, p.comprovante)), resposta)
    })

    const conflito = { erro: 'estado_mudou' }
    painel.post(`${base}/:id/assumir`, async (req, resposta) =>
      (await atendimento.assumir(id.parse(req.params).id)) ? { ok: true } : resposta.code(409).send(conflito))

    painel.post(`${base}/:id/mensagens`, async (req, resposta) => {
      const corpo = z.object({ id: z.uuid(), texto: z.string().trim().min(1).max(2000) }).parse(req.body)
      const ok = await atendimento.responder(id.parse(req.params).id, corpo.id, corpo.texto)
      return ok ? { ok } : resposta.code(409).send(conflito)
    })

    painel.post(`${base}/:id/encerrar`, async (req, resposta) =>
      (await atendimento.encerrar(id.parse(req.params).id)) ? { ok: true } : resposta.code(409).send(conflito))

    painel.post(`${base}/:id/acordos/:acordo/resolver`, async (req, resposta) => {
      const p = z.object({ id: z.uuid(), acordo: z.uuid() }).parse(req.params)
      const { erp_acordo_id } = z.object({ erp_acordo_id: z.number().int().positive().max(2_147_483_647).nullable() }).parse(req.body)
      return (await atendimento.resolverAcordo(p.id, p.acordo, erp_acordo_id)) ? { ok: true } : resposta.code(409).send(conflito)
    })
  })
}
