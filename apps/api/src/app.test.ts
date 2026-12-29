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
    imagem: async (id: string, dados: Buffer, tipo = 'image/png') =>
      app.inject({ method: 'POST', url: `/api/conversa/comprovantes?id=${id}`, cookies, payload: dados, headers: { 'content-type': tipo } }),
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
  assert.deepEqual((await b.get()).json(), { modo: 'identificacao', nome: null, digitando: false, posicao: null, mensagens: [] })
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

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const LISTA = '/api/atendente/conversas'

test('comprovante: grava uma vez, so aceita imagem de verdade e so o dono ve', async () => {
  const a = await abrir()
  assert.equal((await a.imagem(randomUUID(), PNG)).statusCode, 409)
  await a.post('/identificacao', dados())
  const id = randomUUID()
  assert.equal((await a.imagem(id, PNG)).statusCode, 202)
  assert.equal((await a.imagem(id, PNG)).statusCode, 202)
  assert.equal((await a.imagem(randomUUID(), Buffer.from('<script>alert(1)</script>'))).statusCode, 415)
  assert.equal((await a.imagem(randomUUID(), Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).statusCode, 413)
  const enviados = (await a.get()).json().mensagens.filter((m: { anexo: { tipo: string } | null }) => m.anexo?.tipo === 'comprovante')
  assert.equal(enviados.length, 1)
  const url = `/comprovantes/${enviados[0].anexo.comprovante_id}`
  const r = await a.get(url)
  assert.equal(r.headers['content-type'], 'image/png')
  assert.equal(r.headers['x-content-type-options'], 'nosniff')
  assert.equal((await (await abrir()).get(url)).statusCode, 404)
})

test('painel: so atendente entra, e conversa com o bot nao aparece', async () => {
  const a = await abrir()
  await a.post('/identificacao', dados())
  assert.equal((await app.inject({ method: 'GET', url: LISTA })).statusCode, 401)
  assert.equal((await (await entrar('admin', 'senha-admin')).chamar('GET', LISTA)).statusCode, 403)
  const { rows: [c] } = await banco.pool.query("SELECT id FROM atendimento.conversas WHERE modo = 'bot' ORDER BY criada_em DESC LIMIT 1")
  const atendente = await entrar('atendente', 'senha-atendente')
  assert.equal((await atendente.chamar('GET', `${LISTA}/${c.id}`)).statusCode, 404)
})

test('atendimento completo: fila, assumir uma vez, responder, encerrar', async () => {
  await banco.pool.query('TRUNCATE atendimento.conversas, atendimento.erros_cpf CASCADE')
  const a = await abrir()
  for (let i = 0; i < 3; i++) await a.post('/identificacao', dados('1980-01-01', '111.222.333-96'))
  assert.equal((await a.get()).json().posicao, 1)
  const atendente = await entrar('atendente', 'senha-atendente')
  const [item] = (await atendente.chamar('GET', LISTA)).json()
  assert.equal(item.motivo, 'verificacao_bloqueada')
  const url = `${LISTA}/${item.id}`
  const aberta = (await atendente.chamar('GET', url)).json()
  assert.deepEqual([aberta.verificada, aberta.nome, aberta.cpf_nao_verificado], [false, null, '11122233396'])
  // Sem verificacao, o painel nao consulta divida.
  assert.equal((await atendente.chamar('GET', `${url}/divida`)).statusCode, 404)
  const msg = { id: randomUUID(), texto: 'Oi, sou a Ana.' }
  assert.equal((await atendente.chamar('POST', `${url}/mensagens`, msg)).statusCode, 409)
  const cliques = await Promise.all([atendente.chamar('POST', `${url}/assumir`), atendente.chamar('POST', `${url}/assumir`)])
  assert.deepEqual(cliques.map((r) => r.statusCode).sort(), [200, 409])
  await atendente.chamar('POST', `${url}/mensagens`, msg)
  await atendente.chamar('POST', `${url}/mensagens`, msg)
  await a.post('/mensagens', { id: randomUUID(), texto: 'oi Ana' })
  const visto = (await a.get()).json()
  assert.equal(visto.modo, 'humano')
  assert.equal(visto.mensagens.filter((m: { autor: string }) => m.autor === 'atendente').length, 1)
  assert.equal((await atendente.chamar('POST', `${url}/encerrar`)).statusCode, 200)
  assert.equal((await a.get()).json().modo, 'encerrada')
  assert.equal((await atendente.chamar('GET', LISTA)).json().length, 0)
})

test('atendente resolve acordo incerto depois de conferir no ERP', async () => {
  const a = await abrir()
  await a.post('/identificacao', dados())
  const { rows: [c] } = await banco.pool.query("UPDATE atendimento.conversas SET modo = 'humano', motivo_fila = 'acordo_incerto' WHERE modo = 'bot' RETURNING id")
  const { rows: [x] } = await banco.pool.query(
    `INSERT INTO atendimento.acordos (associado_id, boletos, total, entrada, parcelas, calculado_em, estado)
     VALUES (2, '{1}', 60000, 18000, '{42000}', '2026-12-28', 'incerto') RETURNING id`)
  const atendente = await entrar('atendente', 'senha-atendente')
  const url = `${LISTA}/${c.id}/acordos/${x.id}/resolver`
  assert.equal((await atendente.chamar('POST', url, { erp_acordo_id: 5 })).statusCode, 200)
  assert.equal((await atendente.chamar('POST', url, { erp_acordo_id: null })).statusCode, 409)
  assert.equal((await atendente.chamar('GET', `${LISTA}/${c.id}`)).json().acordos[0].estado, 'criado')
})
