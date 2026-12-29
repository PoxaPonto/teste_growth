import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type pg from 'pg'
import { z } from 'zod'
import { comoChat } from '../../db/papeis.ts'
import { buscarComprovante, enviarComprovante, receberComprovante, TAMANHO_MAXIMO } from '../comprovantes/servico.ts'
import type { criarIdentificacaoNoChat } from '../identidade/conversa.ts'
import type { ServicoAcordos } from '../acordos/servico.ts'
import type { ServicoCobranca } from '../cobranca/servico.ts'
import { ErroErp } from '../../erp/cliente.ts'
import { listarMensagens, receberMensagem } from '../mensagens/servico.ts'
import { buscarPorToken, criarConversa, encerrarConversa, type Conversa } from './repositorio.ts'

const COOKIE = 'sessao_associado'
/** Por conversa. A tela consulta ate 60 vezes por minuto. */
const REQUISICOES_POR_MINUTO = 300

/** Conta por minuto, em memoria. Zerar tudo junto evita guardar conversa antiga. */
function criarLimite(maximo: number) {
  let minuto = 0
  let usos = new Map<string, number>()
  return (chave: string) => {
    const agora = Math.floor(Date.now() / 60_000)
    if (agora !== minuto) { minuto = agora; usos = new Map() }
    const n = (usos.get(chave) ?? 0) + 1
    usos.set(chave, n)
    return n <= maximo
  }
}

interface Dependencias {
  pool: pg.Pool
  identificacao: ReturnType<typeof criarIdentificacaoNoChat>
  cobranca: ServicoCobranca
  acordos: ServicoAcordos
}

/** Canal web do associado. A conversa vem sempre do cookie, nunca de um ID na requisicao. */
export function rotasDoAssociado(app: FastifyInstance, { pool, identificacao, cobranca, acordos }: Dependencias) {
  const dentroDoLimite = criarLimite(REQUISICOES_POR_MINUTO)
  const exigirConversa = async (req: FastifyRequest, resposta: FastifyReply): Promise<Conversa | null> => {
    const token = req.cookies[COOKIE]
    const conversa = token ? await buscarPorToken(pool, token) : null
    if (!conversa) await resposta.code(401).send({ erro: 'sessao_expirada' })
    else if (!dentroDoLimite(conversa.id)) {
      await resposta.code(429).header('retry-after', '60').send({ erro: 'muitas_requisicoes' })
      return null
    }
    return conversa
  }
  const limite = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } })

  app.post('/api/conversa', limite(30), async (req, resposta) => {
    const token = req.cookies[COOKIE]
    const atual = token ? await buscarPorToken(pool, token) : null
    if (atual && atual.modo !== 'encerrada') return { modo: atual.modo }
    const nova = await criarConversa(pool)
    await identificacao.iniciar(nova.id)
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
      posicao: conversa.posicao,
      falta: conversa.falta,
      mensagens: await comoChat(pool, conversa.id, (tx) => listarMensagens(tx, conversa.id, depois)),
    }
  })

  // `id` nasce no cliente e se repete no reenvio, para nada contar duas vezes.
  app.post('/api/conversa/mensagens', limite(600), async (req, resposta) => {
    const { id, texto } = z.object({ id: z.uuid(), texto: z.string().trim().min(1).max(1000) }).parse(req.body)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    // Antes da verificacao, quem responde e o codigo, que so pede CPF e data de nascimento.
    const r = (await identificacao.receber(conversa.id, id, texto)) ?? await receberMensagem(pool, conversa.id, id, texto)
    if (r.ok) return resposta.code(202).send({ id: r.id })
    return resposta.code(r.motivo === 'muitas_mensagens' ? 429 : 409).send({ erro: r.motivo })
  })

  app.post('/api/conversa/comprovantes', { ...limite(20), bodyLimit: TAMANHO_MAXIMO }, async (req, resposta) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.query)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    if (!Buffer.isBuffer(req.body)) return resposta.code(415).send({ erro: 'imagem_invalida' })
    const r = await receberComprovante(pool, conversa.id, id, req.body)
    if (r.ok) return resposta.code(202).send({ id: r.id })
    const codigo = r.motivo === 'imagem_invalida' ? 415 : r.motivo.startsWith('muit') ? 429 : 409
    return resposta.code(codigo).send({ erro: r.motivo })
  })

  app.get('/api/conversa/comprovantes/:id', async (req, resposta) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    return enviarComprovante(await comoChat(pool, conversa.id, (tx) => buscarComprovante(tx, conversa.id, id)), resposta)
  })

  const idDoCaminho = z.object({ id: z.uuid() })

  // O acordo so nasce deste clique; a IA nao tem como chamar esta rota.
  app.post('/api/conversa/acordos/:id/confirmar', limite(120), async (req, resposta) => {
    const { id } = idDoCaminho.parse(req.params)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    if (!conversa.associado_id || conversa.modo === 'encerrada') return resposta.code(409).send({ erro: 'indisponivel' })
    const r = await acordos.confirmar(id, conversa.id, conversa.associado_id)
    return r ?? resposta.code(404).send({ erro: 'nao_encontrado' })
  })

  app.post('/api/conversa/acordos/:id/recusar', limite(120), async (req, resposta) => {
    const { id } = idDoCaminho.parse(req.params)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    return { ok: await acordos.recusar(id, conversa.id) }
  })

  app.get('/api/conversa/documentos/:id', limite(120), async (req, resposta) => {
    const { id } = idDoCaminho.parse(req.params)
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    // Abre em outra aba, entao o erro precisa ser legivel para quem clicou.
    const aviso = (codigo: number, texto: string) => resposta.code(codigo).type('text/plain; charset=utf-8').send(texto)
    try {
      const pdf = conversa.associado_id ? await cobranca.baixarDocumento(conversa.id, conversa.associado_id, id) : null
      if (!pdf) return aviso(404, 'Este boleto não está mais disponível. Volte ao chat e peça a segunda via de novo.')
      return resposta.type('application/pdf').header('cache-control', 'private, no-store')
        .header('content-disposition', 'inline; filename="boleto-ficticio.pdf"').send(pdf)
    } catch (erro) {
      if (erro instanceof ErroErp) return aviso(503, 'Não foi possível abrir o boleto agora. Volte ao chat e tente de novo em instantes.')
      throw erro
    }
  })

  app.post('/api/conversa/encerrar', async (req, resposta) => {
    const conversa = await exigirConversa(req, resposta)
    if (!conversa) return resposta
    await encerrarConversa(pool, conversa.id, 'Conversa encerrada. Obrigado pelo contato!')
    return { modo: 'encerrada' }
  })
}
