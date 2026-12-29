import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import { cpfValido, limparCpf } from '../identidade/cpf.ts'
import type { criarServicoIdentidade } from '../identidade/servico.ts'
import { listarMensagens, receberMensagem } from '../mensagens/servico.ts'
import { buscarPorToken, criarConversa, encerrarPeloAssociado, type Conversa } from './repositorio.ts'

const COOKIE = 'sessao_associado'

interface Dependencias {
  pool: pg.Pool
  identidade: ReturnType<typeof criarServicoIdentidade>
}

/** Canal web do associado. A conversa vem sempre do cookie, nunca de um ID na requisicao. */
export function rotasDoAssociado(app: FastifyInstance, { pool, identidade }: Dependencias) {
  const exigirConversa = async (req: FastifyRequest, resposta: FastifyReply): Promise<Conversa | null> => {
    const token = req.cookies[COOKIE]
    const conversa = token ? await buscarPorToken(pool, token) : null
    if (!conversa) await resposta.code(401).send({ erro: 'sessao_expirada' })
    return conversa
  }
  const limite = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } })

  app.post('/api/conversa', limite(30), async (req, resposta) => {
    const token = req.cookies[COOKIE]
    const atual = token ? await buscarPorToken(pool, token) : null
    if (atual && atual.modo !== 'encerrada') return { modo: atual.modo }
    const nova = await criarConversa(pool)
    resposta.setCookie(COOKIE, nova.token, { path: '/api', httpOnly: true, sameSite: 'strict', secure: 'auto' })
    return resposta.code(201).send({ modo: 'identificacao' })
  })

  app.get('/api/conversa', async (req, resposta) => {
    const { depois } = z.object({ depois: z.coerce.number().int().min(0).max(2_147_483_647).default(0) }).parse(req.query)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    return {
      modo: conversa.modo,
      nome: conversa.associado_nome,
      digitando: conversa.digitando,
      mensagens: await listarMensagens(pool, conversa.id, depois),
    }
  })

  // `id` nasce no cliente e se repete no reenvio, para o erro nao contar duas vezes.
  app.post('/api/conversa/identificacao', limite(60), async (req, resposta) => {
    const corpo = z.object({ id: z.uuid(), cpf: z.string().max(20), nascimento: z.iso.date() }).parse(req.body)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    const cpf = limparCpf(corpo.cpf)
    // Erro de digitacao: nao consulta o ERP nem gasta tentativa.
    if (!cpfValido(cpf)) return resposta.code(422).send({ erro: 'cpf_invalido' })
    const r = await identidade.verificar({ conversaId: conversa.id, tentativaId: corpo.id, cpf, nascimento: corpo.nascimento })
    return resposta.code(r.resultado === 'indisponivel' ? 503 : 200).send(r)
  })

  app.post('/api/conversa/mensagens', limite(120), async (req, resposta) => {
    const { id, texto } = z.object({ id: z.uuid(), texto: z.string().trim().min(1).max(1000) }).parse(req.body)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    const r = await receberMensagem(pool, conversa.id, id, texto)
    if (r.ok) return resposta.code(202).send({ id: r.id })
    return resposta.code(r.motivo === 'muitas_mensagens' ? 429 : 409).send({ erro: r.motivo })
  })

  app.post('/api/conversa/encerrar', async (req, resposta) => {
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    await encerrarPeloAssociado(pool, conversa.id)
    return { modo: 'encerrada' }
  })
}
