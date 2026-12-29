import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, afterEach, before, test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { criarBancoDeTeste } from '../../db/banco-de-teste.ts'
import { emTransacao } from '../../db/transacao.ts'
import { criarConversa, transferirParaHumano } from '../conversas/repositorio.ts'
import { ehSaudacao } from './agrupamento.ts'
import { listarMensagens, receberMensagem } from './servico.ts'
import { criarWorker, type Responder } from './worker.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
let worker: ReturnType<typeof criarWorker> | undefined
before(async () => { banco = await criarBancoDeTeste() })
afterEach(async () => { await worker?.parar(); worker = undefined })
after(() => banco?.remover())

const iniciar = (responder: Responder, limiteTurnoMs = 5000) => {
  worker = criarWorker(banco.pool, { responder, intervaloMs: 20, limiteTurnoMs })
  worker.iniciar()
}
const verificada = async () => {
  const { id } = await criarConversa(banco.pool)
  await banco.pool.query(
    "UPDATE atendimento.conversas SET modo = 'bot', associado_id = 2, associado_nome = 'Joana', verificada_em = now() WHERE id = $1", [id])
  return id
}
const enviar = (id: string, texto: string, clienteId: string = randomUUID()) => receberMensagem(banco.pool, id, clienteId, texto)
const doBot = async (id: string) => (await listarMensagens(banco.pool, id)).filter((m) => m.autor === 'bot').map((m) => m.texto)
const estado = async (id: string) => (await banco.pool.query('SELECT * FROM atendimento.conversas WHERE id = $1', [id])).rows[0]
async function ate(condicao: () => Promise<boolean>, limite = 8000) {
  const fim = Date.now() + limite
  while (!(await condicao())) {
    if (Date.now() > fim) assert.fail('tempo esgotado')
    await esperar(25)
  }
}
const eco: Responder = async ({ pendentes }) => ({ texto: pendentes.map((m) => m.texto).join(' | ') })

test('reconhece saudacao pura', () => {
  for (const t of ['oi', 'Oi!', 'bom dia', 'olá, boa tarde']) assert.equal(ehSaudacao(t), true, t)
  for (const t of ['oi preciso do boleto', 'urgente pfv', 'sim', '...']) assert.equal(ehSaudacao(t), false, t)
})

test('a mesma mensagem enviada 5 vezes ao mesmo tempo e gravada e respondida uma vez', async () => {
  iniciar(eco)
  const id = await verificada()
  const clienteId = randomUUID()
  const r = await Promise.all(Array.from({ length: 5 }, () => enviar(id, 'quanto eu devo?', clienteId)))
  assert.equal(r.filter((x) => x.ok && !x.repetida).length, 1)
  await ate(async () => (await doBot(id)).length > 0)
  assert.equal((await enviar(id, 'quanto eu devo?', clienteId)).ok, true)
  await esperar(1300)
  assert.deepEqual(await doBot(id), ['quanto eu devo?'])
})

test('dois "sim" com IDs diferentes sao duas mensagens', async () => {
  const id = await verificada()
  await enviar(id, 'sim')
  await enviar(id, 'sim')
  assert.equal((await listarMensagens(banco.pool, id)).length, 2)
})

test('conversa D13: quatro mensagens seguidas, uma resposta', async () => {
  // Demora como a IA: mensagem que chega nesse meio tempo entra na mesma resposta.
  iniciar(async (c) => { await esperar(1000); return eco(c) })
  const id = await verificada()
  for (const t of ['oi', 'bom dia', 'preciso do boleto', 'urgente pfv']) {
    await enviar(id, t)
    await esperar(t === 'oi' ? 1500 : 300)
  }
  await ate(async () => (await doBot(id)).length > 0)
  assert.deepEqual(await doBot(id), ['oi | bom dia | preciso do boleto | urgente pfv'])
  assert.equal((await estado(id)).processar_em, null)
})

test('mensagem que chega durante a resposta: refaz e inclui a nova', async () => {
  let vezes = 0
  iniciar(async (c) => { vezes++; await esperar(400); return eco(c) })
  const id = await verificada()
  await enviar(id, 'boleto')
  await ate(async () => vezes === 1)
  await enviar(id, 'do carro')
  await ate(async () => (await doBot(id)).length > 0)
  assert.deepEqual(await doBot(id), ['boleto | do carro'])
  assert.equal(vezes, 2)
})

test('se algo ja foi alterado, nao refaz: responde e trata a nova depois', async () => {
  let vezes = 0
  iniciar(async (c) => { vezes++; await esperar(400); return { ...(await eco(c)), teveEfeito: true } })
  const id = await verificada()
  await enviar(id, 'confirmo')
  await ate(async () => vezes === 1)
  await enviar(id, 'obrigado')
  await ate(async () => (await doBot(id)).length === 2)
  assert.deepEqual(await doBot(id), ['confirmo', 'obrigado'])
})

test('erro e demora mandam para um humano, com aviso', async () => {
  iniciar(async ({ pendentes }) => {
    if (pendentes[0]!.texto === 'erro') throw new Error('falhou')
    await esperar(1500)
    return { texto: 'tarde demais' }
  }, 300)
  const erro = await verificada()
  const lento = await verificada()
  await enviar(erro, 'erro')
  await enviar(lento, 'lento')
  await ate(async () => (await estado(erro)).modo === 'fila' && (await estado(lento)).modo === 'fila')
  assert.equal((await estado(erro)).motivo_fila, 'falha_tecnica')
  assert.equal((await estado(lento)).motivo_fila, 'demora')
  await esperar(1500)
  assert.deepEqual(await doBot(lento), [])
  assert.equal((await listarMensagens(banco.pool, lento)).at(-1)!.autor, 'sistema')
})

test('se a conversa vai para um humano durante a resposta, o bot se cala', async () => {
  let comecou = false
  iniciar(async (c) => { comecou = true; await esperar(400); return eco(c) })
  const id = await verificada()
  await enviar(id, 'oi, boleto')
  await ate(async () => comecou)
  await emTransacao(banco.pool, (tx) => transferirParaHumano(tx, id, 'pedido_do_associado'))
  await esperar(600)
  assert.deepEqual(await doBot(id), [])
  // Na fila, o associado continua escrevendo e o bot nao responde.
  assert.equal((await enviar(id, 'ainda estou aqui')).ok, true)
  assert.equal((await estado(id)).processar_em, null)
})

test('se o processo cair no meio, outro assume quando o lease vence', async () => {
  const id = await verificada()
  await enviar(id, 'boleto')
  await banco.pool.query(
    "UPDATE atendimento.conversas SET processar_em = now(), lease_token = gen_random_uuid(), lease_ate = now() + interval '500 ms' WHERE id = $1", [id])
  iniciar(eco)
  await ate(async () => (await doBot(id)).length > 0)
  assert.deepEqual(await doBot(id), ['boleto'])
})

test('sem verificacao nao aceita mensagem; e ha limite por minuto', async () => {
  const { id } = await criarConversa(banco.pool)
  assert.deepEqual(await enviar(id, 'oi'), { ok: false, motivo: 'identificacao_necessaria' })
  const outra = await verificada()
  const r = []
  for (let i = 0; i < 21; i++) r.push(await enviar(outra, `m${i}`))
  assert.deepEqual(r.at(-1), { ok: false, motivo: 'muitas_mensagens' })
  assert.equal(r.filter((x) => x.ok).length, 20)
})
