import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import pg from 'pg'
import { criarApp } from './app.ts'
import { semear } from './seed.ts'

// Banco descartavel: os testes nunca tocam nos dados de desenvolvimento.
const banco = `growth_teste_${process.pid}`
const url = new URL(process.env.DATABASE_URL!)
const admin = new pg.Client({ connectionString: url.href })
url.pathname = `/${banco}`
const pool = new pg.Pool({ connectionString: url.href })
const app = criarApp(pool, {
  urlPublica: 'http://erp',
  comportamento: { latencia_valor_ms: 0, latencia_demais_ms: 0, taxa_falha: 0, taxa_pico: 0 },
})

before(async () => {
  await admin.connect()
  await admin.query(`CREATE DATABASE ${banco}`)
  await pool.query('CREATE SCHEMA erp')
  await pool.query(await readFile(new URL('../../api/src/db/migrations/002_erp.sql', import.meta.url), 'utf8'))
})
after(async () => {
  await app.close()
  await pool.end()
  await admin.query(`DROP DATABASE ${banco}`)
  await admin.end()
})
beforeEach(async () => { await app.inject({ method: 'POST', url: '/_simulador/reiniciar' }) })

const get = (u: string) => app.inject({ method: 'GET', url: u })
const post = (u: string, payload?: object) => app.inject({ method: 'POST', url: u, ...(payload && { payload }) })
const abertos = async (associado: number) =>
  (await get(`/associados/${associado}/boletos?status=aberto`)).json() as { id: number; placa: string }[]

test('busca associado por CPF, com ou sem mascara', async () => {
  const r = await get('/associados?cpf=123.456.789-09')
  assert.equal(r.json().nome, 'Marcos Almeida')
  assert.equal(r.json().data_nascimento, '1985-03-14')
  assert.equal((await get('/associados?cpf=00000000000')).statusCode, 404)
})

test('cada cenario tem os boletos abertos esperados', async () => {
  const esperado = [1, 3, 2, 1, 2, 0, 5, 2, 1, 1]
  for (const [i, n] of esperado.entries()) assert.equal((await abertos(i + 1)).length, n, `associado ${i + 1}`)
  assert.deepEqual((await abertos(4)).map((b) => b.placa), ['DEF4G56'])
})

test('pagamento de ontem ainda nao aparece; depois de compensar, sim', async () => {
  const [boleto] = await abertos(9)
  const visiveis = async () => (await get('/pagamentos?associado_id=9')).json().map((p: { boleto_id: number }) => p.boleto_id)
  assert.ok(!(await visiveis()).includes(boleto!.id))
  await pool.query("UPDATE erp.pagamentos SET compensado_em = '2020-01-01' WHERE boleto_id = $1", [boleto!.id])
  assert.ok((await visiveis()).includes(boleto!.id))
  assert.equal((await abertos(9)).length, 0)
})

test('segunda via devolve linha e um PDF de verdade', async () => {
  const [boleto] = await abertos(1)
  const via = (await post(`/boletos/${boleto!.id}/segunda-via`)).json()
  assert.ok(via.linha_digitavel.endsWith('0000018990'))
  const pdf = await get(new URL(via.url_pdf).pathname)
  assert.equal(pdf.headers['content-type'], 'application/pdf')
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-')
  assert.equal((await get('/documentos/invalido.pdf')).statusCode, 404)
})

test('acordo soma os centavos certos e cada chamada cria um novo', async () => {
  const boletos = (await abertos(2)).map((b) => b.id)
  let total = 0
  for (const b of boletos) total += Math.round((await get(`/boletos/${b}/valor-atualizado`)).json().total * 100)
  const corpo = { associado_id: 2, boletos, parcelas: 3, valor_entrada: 180.01 }
  const r = await post('/acordos', corpo)
  assert.equal(r.statusCode, 201)
  const soma = r.json().parcelas.reduce((s: number, p: { valor: number }) => s + Math.round(p.valor * 100), 0)
  assert.equal(soma + 18001, total)
  assert.notEqual((await post('/acordos', corpo)).json().acordo_id, r.json().acordo_id)
})

test('acordo recusa boleto de outro associado', async () => {
  const [alheio] = await abertos(1)
  const r = await post('/acordos', { associado_id: 2, boletos: [alheio!.id], parcelas: 1, valor_entrada: 0 })
  assert.equal(r.statusCode, 422)
})

test('acordo ambiguo: grava, mas quem chamou nao recebe resposta', async () => {
  const endereco = await app.listen({ port: 0, host: '127.0.0.1' })
  await app.inject({ method: 'PUT', url: '/_simulador', payload: { acordo_grava_sem_responder: true } })
  const boletos = (await abertos(2)).map((b) => b.id)
  await assert.rejects(fetch(`${endereco}/acordos`, {
    signal: AbortSignal.timeout(5000), method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ associado_id: 2, boletos, parcelas: 3, valor_entrada: 180 }),
  }), { name: 'TypeError' })
  assert.equal((await pool.query('SELECT 1 FROM erp.acordos')).rowCount, 1)
})

test('falha ligada devolve 500 ou 503; entrada invalida devolve 400', async () => {
  assert.equal((await get('/associados/abc/boletos')).statusCode, 400)
  await app.inject({ method: 'PUT', url: '/_simulador', payload: { taxa_falha: 1 } })
  assert.ok([500, 503].includes((await get('/associados?cpf=12345678909')).statusCode))
})

test('semear de novo recria os mesmos dados', async () => {
  await semear(pool)
  assert.equal((await pool.query('SELECT 1 FROM erp.associados')).rowCount, 10)
})
