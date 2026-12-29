import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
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

interface Estado { modo: string; nome: string | null; falta: string | null; digitando: boolean; mensagens: { id: number; autor: string; texto: string; anexo: { tipo: string } | null }[] }
const ultima = (e: Estado) => e.mensagens.at(-1)!.texto

// Cada conversa vem de um IP, para o limite de requisicoes nao misturar os testes.
let ip = 0
async function abrir() {
  const remoteAddress = `10.0.0.${++ip}`
  const r = await app.inject({ remoteAddress, method: 'POST', url: '/api/conversa' })
  const { name, value } = r.cookies[0]!
  const cookies = { [name]: value }
  const post = async (u: string, payload: object = {}) => app.inject({ remoteAddress, method: 'POST', url: `/api/conversa${u}`, cookies, payload })
  const get = async (u = '') => app.inject({ remoteAddress, method: 'GET', url: `/api/conversa${u}`, cookies })
  /** Escreve no chat e espera o sistema responder. */
  const dizer = async (texto: string, id: string = randomUUID()) => {
    assert.equal((await post('/mensagens', { id, texto })).statusCode, 202)
    let e = (await get()).json()
    for (let i = 0; i < 200 && e.modo === 'identificacao' && e.digitando; i++) {
      await new Promise((ok) => setTimeout(ok, 10))
      e = (await get()).json()
    }
    return e as Estado
  }
  return {
    dizer,
    identificar: (nascimento = '02/09/1990', cpf = '987.654.321-00') => dizer(`${cpf}, ${nascimento}`),
    cookie: r.cookies[0]!,
    imagem: async (id: string, dados: Buffer, tipo = 'image/png') =>
      app.inject({ remoteAddress, method: 'POST', url: `/api/conversa/comprovantes?id=${id}`, cookies, payload: dados, headers: { 'content-type': tipo } }),
    get, post,
  }
}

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

test('identificacao no chat: pede CPF, depois a data, e uma conversa nao ve a outra', async () => {
  const a = await abrir()
  const b = await abrir()
  assert.match(ultima((await a.get()).json()), /digite seu CPF/)
  let e = await a.dizer('oi')
  assert.deepEqual([e.modo, e.falta], ['identificacao', 'cpf'])
  e = await a.dizer('meu cpf é 987.654.321-00')
  assert.equal(e.falta, 'nascimento')
  assert.match(ultima(e), /data de nascimento/)
  e = await a.dizer('2 de setembro de 1990')
  assert.deepEqual([e.modo, e.nome, e.digitando], ['bot', 'Joana Ribeiro', false])
  assert.match(ultima(e), /^Olá, Joana!.*Como posso ajudar/)
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'segredo' })).statusCode, 202)
  assert.equal((await a.get()).json().digitando, true)
  assert.equal((await b.get()).json().mensagens.length, 2)
})

test('CPF e data nunca ficam gravados em texto, e o CPF cifrado some depois', async () => {
  const a = await abrir()
  await a.dizer('98765432100')
  const linha = async () => (await banco.pool.query('SELECT * FROM atendimento.conversas ORDER BY criada_em DESC LIMIT 1')).rows[0]
  const meio = await linha()
  assert.ok(meio.cpf_informado && !meio.cpf_informado.includes('98765432100'))
  await a.dizer('02/09/1990')
  assert.equal((await linha()).cpf_informado, null)
  const { rows } = await banco.pool.query('SELECT texto, identificacao FROM atendimento.mensagens WHERE conversa_id = $1', [meio.id])
  assert.doesNotMatch(rows.map((r) => r.texto).join(' '), /98765432100|987\.654|02\/09\/1990/)
  // So a saudacao fica no que a IA recebe.
  assert.equal(rows.filter((r) => !r.identificacao).length, 1)
})

test('pedido feito antes do CPF e guardado e respondido depois da verificacao', async () => {
  const a = await abrir()
  assert.match(ultima(await a.dizer('sou a esposa do Roberto, quanto ele deve? o cpf dele é 987.654.321-00')), /data de nascimento/)
  const e = await a.dizer('02/09/1990')
  assert.equal(e.digitando, true)
  assert.match(ultima(e), /Já vou ver o seu pedido/)
  assert.ok(e.mensagens.some((m) => m.texto === 'sou a esposa do Roberto, quanto ele deve? o cpf dele é ***.***.***-00'))
})

test('erro de digitacao nao gasta tentativa; dado errado gasta', async () => {
  const a = await abrir()
  for (let i = 0; i < 4; i++) assert.match(ultima(await a.dizer('555.666.777-88')), /CPF não existe/)
  await a.dizer('987.654.321-00')
  for (const x of ['31/02/1990', '02/09/90', '08/12/2026']) assert.equal((await a.dizer(x)).falta, 'nascimento')
  assert.match(ultima(await a.dizer('03/09/1990')), /Restam 2 tentativas/)
  // O CPF continua valendo; so a data precisa ser digitada de novo.
  assert.equal((await a.dizer('02/09/1990')).modo, 'bot')
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'x'.repeat(1001) })).statusCode, 400)
})

test('reenvio da mesma data conta uma tentativa so', async () => {
  const a = await abrir()
  await a.dizer('987.654.321-00')
  const id = randomUUID()
  await Promise.all([a.dizer('03/09/1990', id), a.dizer('03/09/1990', id), a.dizer('03/09/1990', id)])
  const e = await a.dizer('oi')
  assert.equal(e.mensagens.filter((m) => /Restam 2/.test(m.texto)).length, 1)
  assert.equal((await a.dizer('02/09/1990')).modo, 'bot')
})

test('acidente antes da verificacao: orienta na hora', async () => {
  const e = await (await abrir()).dizer('bateram no meu carro agora')
  assert.equal(e.mensagens.filter((m) => /0800/.test(m.texto)).length, 2)
})

test('bloqueado: vai para a fila e continua podendo escrever', async () => {
  const a = await abrir()
  for (let i = 0; i < 3; i++) await a.identificar('01/01/1980', '123.456.789-09')
  const estado = (await a.get()).json()
  assert.equal(estado.modo, 'fila')
  assert.equal(estado.nome, null)
  assert.match(ultima(estado), /atendente/)
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'sou eu mesmo' })).statusCode, 202)
})

test('sessao parada por 30 minutos expira; na fila, nao', async () => {
  const a = await abrir()
  await a.identificar()
  await banco.pool.query("UPDATE atendimento.conversas SET ultima_atividade = now() - interval '31 minutes'")
  assert.equal((await a.get()).statusCode, 401)
  await banco.pool.query("UPDATE atendimento.conversas SET modo = 'fila' WHERE modo = 'bot'")
  assert.equal((await a.get()).statusCode, 200)
})

test('encerrada nao aceita mensagem, e abrir de novo cria outra conversa', async () => {
  const a = await abrir()
  await a.identificar()
  assert.equal((await a.post('/encerrar')).json().modo, 'encerrada')
  assert.equal((await a.post('/mensagens', { id: randomUUID(), texto: 'oi' })).json().erro, 'encerrada')
  assert.equal((await a.post('')).statusCode, 201)
})

async function entrar(papel: string, senha: string) {
  const r = await app.inject({ remoteAddress: `10.0.1.${++ip}`, method: 'POST', url: '/api/painel/entrar', payload: { papel, senha } })
  const cookies = Object.fromEntries(r.cookies.map((c) => [c.name, c.value]))
  return {
    status: r.statusCode,
    cookies,
    chamar: (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => app.inject({ method, url, cookies, ...(payload && { payload }) }),
  }
}
const cookiesDe = async (papel: 'admin' | 'atendente') => (await entrar(papel, `senha-${papel}`)).cookies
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
  assert.deepEqual(await config.obterComChave(), { provedor: 'gemini', modelo: 'gemini-y', chave: CHAVE, url_base: null })
  const outra = criarServicos({ pool: banco.pool, erp: criarClienteErp('http://127.0.0.1:1'), chaveMestra: 'cd'.repeat(32) }).configuracao
  await assert.rejects(outra.obterComChave())
})

test('outra API: recusa endereco interno e prende a chave a URL', async () => {
  const admin = await entrar('admin', 'senha-admin')
  const salvar = (url_base: string | undefined, chave?: string) => admin.chamar('PUT', '/api/admin/ia', { provedor: 'outra', modelo: 'org/m', url_base, chave })
  for (const u of [undefined, 'http://api.exemplo.com/v1', 'https://localhost/v1', 'https://127.0.0.1/v1', 'https://169.254.169.254/']) {
    assert.equal((await salvar(u, CHAVE)).json().erro, 'url_invalida', u)
  }
  assert.equal((await salvar('https://api.exemplo.com/v1/', CHAVE)).json().atual.url_base, 'https://api.exemplo.com/v1')
  assert.equal((await salvar('https://api.exemplo.com/v1')).statusCode, 200)
  // Mesma chave em outro endereco: precisa digitar de novo.
  assert.equal((await salvar('https://mau.exemplo.com/v1')).statusCode, 422)
  await banco.pool.query("UPDATE atendimento.config_ia SET url_base = 'https://mau.exemplo.com/v1'")
  await assert.rejects(criarServicos({ pool: banco.pool, erp: criarClienteErp('http://127.0.0.1:1'), chaveMestra: 'ab'.repeat(32) }).configuracao.obterComChave())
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
  await a.identificar()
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
  await a.identificar()
  assert.equal((await app.inject({ method: 'GET', url: LISTA })).statusCode, 401)
  assert.equal((await (await entrar('admin', 'senha-admin')).chamar('GET', LISTA)).statusCode, 403)
  const { rows: [c] } = await banco.pool.query("SELECT id FROM atendimento.conversas WHERE modo = 'bot' ORDER BY criada_em DESC LIMIT 1")
  const atendente = await entrar('atendente', 'senha-atendente')
  assert.equal((await atendente.chamar('GET', `${LISTA}/${c.id}`)).statusCode, 404)
})

test('atendimento completo: fila, assumir uma vez, responder, encerrar', async () => {
  await banco.dono.query('TRUNCATE atendimento.conversas, atendimento.erros_cpf CASCADE')
  const a = await abrir()
  for (let i = 0; i < 3; i++) await a.identificar('01/01/1980', '111.222.333-96')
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
  // O painel destaca quem espera resposta, e o destaque some quando o atendente responde.
  const naLista = async () => (await atendente.chamar('GET', LISTA)).json()[0]
  const esperando = await naLista()
  assert.equal(esperando.sem_resposta, 1)
  assert.ok(esperando.ultima_do_associado > 0)
  await atendente.chamar('POST', `${url}/mensagens`, { id: randomUUID(), texto: 'Pode falar.' })
  assert.equal((await naLista()).sem_resposta, 0)
  const visto = (await a.get()).json()
  assert.equal(visto.modo, 'humano')
  assert.equal(visto.mensagens.filter((m: { autor: string }) => m.autor === 'atendente').length, 2)
  assert.equal((await atendente.chamar('POST', `${url}/encerrar`)).statusCode, 200)
  assert.equal((await a.get()).json().modo, 'encerrada')
  assert.equal((await atendente.chamar('GET', LISTA)).json().length, 0)
})

test('atendente resolve acordo incerto depois de conferir no ERP', async () => {
  const a = await abrir()
  await a.identificar()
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

test('dados de teste: desligados por padrao; ligados, listam e recomecam sem apagar a IA', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/demonstracao' })).statusCode, 404)
  const pedidos: string[] = []
  const simulador = createServer((req, r) => {
    pedidos.push(`${req.method} ${req.url}`)
    r.setHeader('content-type', 'application/json')
    r.end(JSON.stringify(req.method === 'GET' ? [{ nome: 'Marcos', cpf: '1', nascimento: '1985-03-14', cenario: 'c', frase: 'f', email: 'x' }] : { ok: true }))
  }).listen(0, '127.0.0.1')
  await once(simulador, 'listening')
  const servicos = criarServicos({ pool: banco.pool, erp: criarClienteErp('http://127.0.0.1:1'), chaveMestra: 'ab'.repeat(32) })
  const demo = await criarApp({
    pool: banco.pool, servicos, senhas: { atendente: 'senha-atendente', admin: 'senha-admin' },
    demonstracao: `http://127.0.0.1:${(simulador.address() as AddressInfo).port}`,
  })
  try {
    assert.deepEqual((await demo.inject({ method: 'GET', url: '/api/demonstracao' })).json().associados, [{ nome: 'Marcos', cpf: '1', nascimento: '1985-03-14', cenario: 'c', frase: 'f' }])
    const url = '/api/demonstracao/recomecar'
    const recomecar = async (papel: 'admin' | 'atendente' | null, payload: object) => {
      const cookies = papel ? await cookiesDe(papel) : {}
      return (await demo.inject({ method: 'POST', url, payload, cookies })).statusCode
    }
    assert.equal(await recomecar(null, { confirmar: true }), 401)
    assert.equal(await recomecar('atendente', { confirmar: true }), 403)
    assert.ok(!pedidos.includes('POST /_simulador/reiniciar'))
    assert.equal(await recomecar('admin', {}), 400)
    assert.equal(await recomecar('admin', { confirmar: true }), 200)
    assert.ok(pedidos.includes('POST /_simulador/reiniciar'))
    const conta = async (t: string) => (await banco.pool.query(`SELECT count(*)::int n FROM atendimento.${t}`)).rows[0].n
    assert.deepEqual([await conta('conversas'), await conta('acordos'), await conta('config_ia')], [0, 0, 1])
  } finally {
    await demo.close()
    simulador.close()
  }
})

test('metricas: so administrador, e os numeros batem com as conversas', async () => {
  const URL = '/api/admin/metricas?dias=7'
  assert.equal((await app.inject({ method: 'GET', url: URL })).statusCode, 401)
  assert.equal((await (await entrar('atendente', 'senha-atendente')).chamar('GET', URL)).statusCode, 403)
  await banco.dono.query('TRUNCATE atendimento.conversas CASCADE')
  const nova = async (modo: string, motivo: string | null, ha = '1 hour') => (await banco.pool.query(
    `INSERT INTO atendimento.conversas (canal, token_hash, modo, motivo_fila, na_fila_desde, associado_id, associado_nome, verificada_em, criada_em, ultima_atividade)
     VALUES ('web', gen_random_uuid()::text::bytea, $1, $2, now(), 2, 'Joana', now() - $3::interval, now() - $3::interval, now()) RETURNING id`, [modo, motivo, ha])).rows[0].id
  const base = Date.now() - 60_000
  const falas = (id: string, ...lista: [string, number][]) => Promise.all(lista.map(([autor, s]) => banco.pool.query(
    "INSERT INTO atendimento.mensagens (id, conversa_id, autor, texto, criada_em) OVERRIDING SYSTEM VALUE VALUES (100000 + $3, $1, $2, 'x', $4)", [id, autor, s, new Date(base + s * 1000)])))
  const turno = (id: string, modelo: string) => banco.pool.query(
    `INSERT INTO atendimento.turnos_ia (conversa_id, provedor, modelo, chamadas, tokens_entrada, tokens_cache, tokens_saida, ferramentas, latencia_ia_ms, latencia_total_ms, valores_bloqueados)
     VALUES ($1, 'openai', $2, 1, 1000000, 0, 0, '{}', 1, 1, 1)`, [id, modelo])
  const resolvida = await nova('encerrada', null)
  await turno(resolvida, 'gpt-6-luna')
  // 5 s ate a resposta util; o aviso no meio e o segundo cartao nao contam.
  await falas(resolvida, ['associado', 0], ['sistema', 3], ['bot', 5], ['bot', 6])
  const humano = await nova('fila', 'sinistro')
  await turno(humano, 'gpt-6-luna')
  await nova('bot', null)
  await nova('encerrada', 'sinistro', '20 days')
  const admin = await entrar('admin', 'senha-admin')
  const resposta = await admin.chamar('GET', URL)
  assert.equal(resposta.statusCode, 200, resposta.body)
  const m = resposta.json()
  assert.deepEqual(m.conversas, { iniciadas: 3, verificadas: 3, humano: 1, resolvidas: 1, na_fila: 1 })
  assert.deepEqual(m.motivos, [{ motivo: 'sinistro', total: 1 }])
  assert.deepEqual([m.tempo.respostas, Math.round(m.tempo.p95_ms)], [1, 5000])
  // O gasto da conversa que foi para humano tambem entra.
  assert.equal(m.custo.por_resolvida.toFixed(2), '1.16')
  assert.equal(m.respostas_bloqueadas, 2)
  await turno(humano, 'modelo-sem-preco')
  assert.equal((await admin.chamar('GET', URL)).json().custo.total, null)
  assert.equal((await admin.chamar('GET', '/api/admin/metricas?dias=9999')).statusCode, 400)
})

test('limite por conversa: uma exagerada para, e outra no mesmo IP continua', async () => {
  // Longe da virada do minuto, quando a conta zera.
  if (new Date().getSeconds() > 52) await new Promise((ok) => setTimeout(ok, 8500))
  const remoteAddress = '10.0.9.9'
  const criar = async () => {
    const r = await app.inject({ method: 'POST', url: '/api/conversa', remoteAddress })
    const cookies = { [r.cookies[0]!.name]: r.cookies[0]!.value }
    return () => app.inject({ method: 'GET', url: '/api/conversa', remoteAddress, cookies })
  }
  const [exagerada, normal] = [await criar(), await criar()]
  const status = []
  for (let i = 0; i < 31; i++) status.push(...(await Promise.all(Array.from({ length: 10 }, exagerada))).map((r) => r.statusCode))
  assert.equal(status.filter((s) => s === 200).length, 300)
  assert.equal(status.filter((s) => s === 429).length, 10)
  assert.equal((await normal()).statusCode, 200)
})

test('limite de login: vale o IP informado pelo proxy local, e so por ele', async () => {
  const errar = async (remoteAddress: string, origem: string) => (await app.inject({
    remoteAddress, method: 'POST', url: '/api/painel/entrar', headers: { 'x-forwarded-for': origem }, payload: { papel: 'admin', senha: 'errada' },
  })).statusCode
  for (let i = 0; i < 10; i++) assert.equal(await errar('127.0.0.1', '198.51.100.7'), 401)
  assert.equal(await errar('127.0.0.1', '198.51.100.7'), 429)
  // Inventar um IP antes do verdadeiro nao escapa do limite, e outra pessoa nao e afetada.
  assert.equal(await errar('127.0.0.1', '203.0.113.1, 198.51.100.7'), 429)
  assert.equal(await errar('127.0.0.1', '198.51.100.8'), 401)
  // Quem chega direto nao escolhe o proprio IP.
  for (let i = 0; i < 10; i++) await errar('198.51.100.9', `192.0.2.${i}`)
  assert.equal(await errar('198.51.100.9', '192.0.2.99'), 429)
})

test('cookie sai com Secure quando o proxy recebeu HTTPS', async () => {
  const abrirCom = async (proto: string) => (await app.inject({
    remoteAddress: '127.0.0.1', method: 'POST', url: '/api/conversa', headers: { 'x-forwarded-for': '198.51.100.20', 'x-forwarded-proto': proto },
  })).cookies[0]!.secure
  assert.equal(await abrirCom('https'), true)
  assert.notEqual(await abrirCom('http'), true)
})

test('toda resposta leva os cabecalhos de protecao, e a imagem mantem os proprios', async () => {
  const a = await abrir()
  await a.identificar()
  await a.imagem(randomUUID(), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]))
  const { comprovante_id } = (await a.get()).json().mensagens.at(-1).anexo
  for (const r of [await a.get(), await app.inject({ url: '/api/admin/ia' }), await app.inject({ url: '/api/nada' })]) {
    assert.equal(r.headers['cache-control'], 'no-store')
    assert.equal(r.headers['x-content-type-options'], 'nosniff')
    assert.match(String(r.headers['content-security-policy']), /default-src 'none'; frame-ancestors 'none'/)
  }
  assert.match(String((await a.get(`/comprovantes/${comprovante_id}`)).headers['content-security-policy']), /sandbox/)
})

test('dez imagens ao mesmo tempo: guarda so cinco, e o reenvio de uma delas continua aceito', async () => {
  const a = await abrir()
  await a.identificar()
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)])
  const ids = Array.from({ length: 10 }, () => randomUUID())
  const codigos = (await Promise.all(ids.map((id) => a.imagem(id, png)))).map((r) => r.statusCode)
  assert.deepEqual(codigos.toSorted(), [...Array(5).fill(202), ...Array(5).fill(429)])
  const doAssociado = (await a.get()).json().mensagens.filter((m: { anexo: unknown }) => m.anexo)
  assert.equal(doAssociado.length, 5)
  assert.equal((await a.imagem(ids[codigos.indexOf(202)]!, png)).statusCode, 202)
})
