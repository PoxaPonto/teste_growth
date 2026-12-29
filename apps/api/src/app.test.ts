import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { criarApp, criarServicos } from './app.ts'
import { criarBancoDeTeste } from './db/banco-de-teste.ts'
import { criarClienteErp } from './erp/cliente.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
let app: FastifyInstance
before(async () => {
  banco = await criarBancoDeTeste()
  const servicos = criarServicos({
    pool: banco.pool, chaveMestra: 'ab'.repeat(32),
    erp: {
      ...criarClienteErp('http://127.0.0.1:1'),
      buscarAssociado: async (cpf) => ({ id: 2, nome: 'Joana Ribeiro', cpf, data_nascimento: '1990-09-02', veiculos: [] }),
    },
  })
  app = await criarApp({ pool: banco.pool, servicos, senhas: { atendente: 'senha-atendente', admin: 'senha-admin' } })
})
after(async () => { await app?.close(); await banco?.remover() })

async function abrir() {
  const r = await app.inject({ method: 'POST', url: '/api/conversa' })
  const { name, value } = r.cookies[0]!
  const cookies = { [name]: value }
  return {
    cookie: r.cookies[0]!,
    get: async (u = '') => app.inject({ method: 'GET', url: `/api/conversa${u}`, cookies }),
    post: async (u: string, payload: object = {}) => app.inject({ method: 'POST', url: `/api/conversa${u}`, cookies, payload }),
  }
}
const dados = (nascimento = '1990-09-02', cpf = '987.654.321-00') => ({ id: randomUUID(), cpf, nascimento })

test('cookie nao pode ser lido por script nem enviado por outro site', async () => {
  const { cookie } = await abrir()
  assert.equal(cookie.httpOnly, true)
  assert.equal(cookie.sameSite, 'Strict')
})

test('sem sessao, tudo devolve 401', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/conversa' })).statusCode, 401)
  const r = await app.inject({ method: 'POST', url: '/api/conversa/mensagens', payload: { id: randomUUID(), texto: 'oi' } })
  assert.equal(r.statusCode, 401)
})

test('fluxo: mensagem so depois da verificacao, e uma conversa nao ve a outra', async () => {
  const a = await abrir()
  const b = await abrir()
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'oi' })).statusCode, 409)
  assert.equal((await a.get()).json().nome, null)
  assert.equal((await a.post('/identificacao', dados())).json().nome, 'Joana Ribeiro')
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'segredo' })).statusCode, 202)
  const estado = (await a.get()).json()
  assert.equal(estado.digitando, true)
  assert.equal(estado.mensagens.length, 2)
  assert.equal((await a.get(`?depois=${estado.mensagens[0].id}`)).json().mensagens.length, 1)
  assert.deepEqual((await b.get()).json(), { modo: 'identificacao', nome: null, digitando: false, mensagens: [] })
})

test('CPF com digito errado nao gasta tentativa; entrada invalida devolve 400', async () => {
  const a = await abrir()
  for (let i = 0; i < 4; i++) assert.equal((await a.post('/identificacao', dados('1990-09-02', '555.666.777-88'))).statusCode, 422)
  assert.equal((await a.post('/identificacao', dados('02/09/1990'))).statusCode, 400)
  assert.equal((await a.post('/identificacao', dados())).json().resultado, 'verificado')
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'x'.repeat(1001) })).statusCode, 400)
})

test('bloqueado: vai para a fila e continua podendo escrever', async () => {
  const a = await abrir()
  for (let i = 0; i < 3; i++) await a.post('/identificacao', dados('1980-01-01', '123.456.789-09'))
  const estado = (await a.get()).json()
  assert.equal(estado.modo, 'fila')
  assert.equal(estado.nome, null)
  assert.match(estado.mensagens[0].texto, /atendente/)
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'sou eu mesmo' })).statusCode, 202)
})

test('sessao parada por 30 minutos expira; na fila, nao', async () => {
  const a = await abrir()
  await a.post('/identificacao', dados())
  await banco.pool.query("UPDATE atendimento.conversas SET ultima_atividade = now() - interval '31 minutes'")
  assert.equal((await a.get()).statusCode, 401)
  await banco.pool.query("UPDATE atendimento.conversas SET modo = 'fila' WHERE modo = 'bot'")
  assert.equal((await a.get()).statusCode, 200)
})

test('encerrada nao aceita mensagem, e abrir de novo cria outra conversa', async () => {
  const a = await abrir()
  await a.post('/identificacao', dados())
  assert.equal((await a.post('/encerrar')).json().modo, 'encerrada')
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'oi' })).json().erro, 'encerrada')
  assert.equal((await a.post('')).statusCode, 201)
})

async function entrar(papel: string, senha: string) {
  const r = await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { papel, senha } })
  const cookies = Object.fromEntries(r.cookies.map((c) => [c.name, c.value]))
  return {
    status: r.statusCode,
    chamar: (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => app.inject({ method, url, cookies, ...(payload && { payload }) }),
  }
}
const CHAVE = 'sk-teste-0123456789-SEGREDO-wxyz'

test('configuracao da IA: so administrador entra', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/admin/ia' })).statusCode, 401)
  assert.equal((await entrar('admin', 'senha-atendente')).status, 401)
  const atendente = await entrar('atendente', 'senha-atendente')
  for (const [m, u] of [['GET', ''], ['PUT', ''], ['POST', '/testar'], ['GET', '/modelos']] as const) {
    assert.equal((await atendente.chamar(m, `/api/admin/ia${u}`)).statusCode, 403)
  }
})

test('chave da IA: cifrada no banco, nunca devolvida, e presa ao provedor', async () => {
  const admin = await entrar('admin', 'senha-admin')
  assert.equal((await admin.chamar('PUT', '/api/admin/ia', { provedor: 'gemini', modelo: 'm' })).statusCode, 422)
  const r = await admin.chamar('PUT', '/api/admin/ia', { provedor: 'gemini', modelo: 'gemini-x', chave: CHAVE })
  assert.equal(r.json().atual.chave_final, 'wxyz')
  for (const corpo of [r.body, (await admin.chamar('GET', '/api/admin/ia')).body]) assert.ok(!corpo.includes('SEGREDO'))
  const { rows } = await banco.pool.query('SELECT * FROM atendimento.config_ia')
  assert.ok(!rows[0].chave_cifrada.includes('SEGREDO'))
  // Trocar so o modelo mantem a chave; trocar o provedor exige digitar de novo.
  assert.equal((await admin.chamar('PUT', '/api/admin/ia', { provedor: 'gemini', modelo: 'gemini-y' })).json().atual.modelo, 'gemini-y')
  assert.equal((await admin.chamar('PUT', '/api/admin/ia', { provedor: 'groq', modelo: 'm' })).statusCode, 422)
  assert.equal((await admin.chamar('PUT', '/api/admin/ia', { provedor: 'http://mau.exemplo', modelo: 'm', chave: CHAVE })).statusCode, 400)
  const config = criarServicos({ pool: banco.pool, erp: criarClienteErp('http://127.0.0.1:1'), chaveMestra: 'ab'.repeat(32) }).configuracao
  assert.deepEqual(await config.obterComChave(), { provedor: 'gemini', modelo: 'gemini-y', chave: CHAVE })
  const outra = criarServicos({ pool: banco.pool, erp: criarClienteErp('http://127.0.0.1:1'), chaveMestra: 'cd'.repeat(32) }).configuracao
  await assert.rejects(outra.obterComChave())
})

test('sair encerra a sessao do painel', async () => {
  const admin = await entrar('admin', 'senha-admin')
  await admin.chamar('POST', '/api/painel/sair')
  assert.equal((await admin.chamar('GET', '/api/admin/ia')).statusCode, 401)
})
