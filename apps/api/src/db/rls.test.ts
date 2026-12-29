import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { criarBancoDeTeste } from './banco-de-teste.ts'
import { comoAtendente, comoChat } from './papeis.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
/** Joana com o bot, Marcos com o bot, Ana ja com o atendente. */
let joana: string, marcos: string, ana: string
const TABELAS = ['conversas', 'mensagens', 'comprovantes', 'documentos', 'acordos']

before(async () => {
  banco = await criarBancoDeTeste()
  const criar = async (associado: number, modo: string) => {
    const { rows: [{ id }] } = await banco.pool.query(
      `INSERT INTO atendimento.conversas (token_hash, modo, associado_id, associado_nome, verificada_em, motivo_fila)
       VALUES (gen_random_uuid()::text::bytea, $2, $1, 'x', now(), CASE WHEN $2 = 'humano' THEN 'comprovante' END) RETURNING id`, [associado, modo])
    await banco.pool.query("INSERT INTO atendimento.mensagens (conversa_id, autor, texto) VALUES ($1, 'associado', 'oi')", [id])
    await banco.pool.query("INSERT INTO atendimento.comprovantes (conversa_id, tipo, dados) VALUES ($1, 'image/png', '\\x00')", [id])
    await banco.pool.query(
      "INSERT INTO atendimento.documentos (associado_id, boleto_id, url_origem, linha_digitavel, vencimento) VALUES ($1, 1, 'u', '1', now())", [associado])
    await banco.pool.query(
      `INSERT INTO atendimento.acordos (associado_id, conversa_id, boletos, total, entrada, parcelas, calculado_em, estado)
       VALUES ($1, $2, '{1}', 100, 30, '{70}', now(), 'incerto')`, [associado, id])
    return id as string
  }
  joana = await criar(2, 'bot')
  marcos = await criar(1, 'bot')
  ana = await criar(3, 'humano')
})
after(() => banco.remover())
const negado = { code: '42501' }

test('toda tabela do atendimento tem RLS ligado', async () => {
  const { rows } = await banco.dono.query(
    "SELECT relname FROM pg_class WHERE relnamespace = 'atendimento'::regnamespace AND relkind = 'r' AND NOT relrowsecurity")
  assert.deepEqual(rows, [])
})

test('chat: sem filtro nenhum na consulta, so aparece a propria conversa', async () => {
  for (const t of TABELAS) {
    assert.equal(await comoChat(banco.pool, joana, async (tx) => (await tx.query(`SELECT count(*)::int n FROM atendimento.${t}`)).rows[0].n), 1, t)
  }
  const { rowCount } = await comoChat(banco.pool, joana, (tx) => tx.query('SELECT 1 FROM atendimento.mensagens WHERE conversa_id = $1', [marcos]))
  assert.equal(rowCount, 0)
})

test('chat: nao escreve na conversa alheia nem se passa por outro', async () => {
  const falar = (conversa: string, autor: string) => comoChat(banco.pool, joana, (tx) =>
    tx.query('INSERT INTO atendimento.mensagens (conversa_id, autor, texto) VALUES ($1, $2, $3)', [conversa, autor, 'x']))
  await assert.rejects(falar(marcos, 'associado'), negado)
  await assert.rejects(falar(joana, 'bot'), negado)
  await assert.rejects(falar(joana, 'atendente'), negado)
})

test('chat: identidade, modo, acordo e dados internos so mudam pelo servidor', async () => {
  for (const sql of [
    'UPDATE atendimento.conversas SET associado_id = 1', "UPDATE atendimento.conversas SET modo = 'humano'",
    "UPDATE atendimento.acordos SET estado = 'criado'", 'DELETE FROM atendimento.mensagens', 'SELECT token_hash FROM atendimento.conversas',
    'SELECT 1 FROM atendimento.config_ia', 'SELECT 1 FROM atendimento.sessoes_painel', 'SELECT 1 FROM atendimento.erros_cpf',
  ]) await assert.rejects(comoChat(banco.pool, joana, (tx) => tx.query(sql)), negado, sql)
})

test('atendente: so ve o que passou para humano e so resolve acordo incerto', async () => {
  for (const t of ['conversas', 'mensagens', 'comprovantes', 'acordos']) {
    assert.equal(await comoAtendente(banco.pool, async (tx) => (await tx.query(`SELECT count(*)::int n FROM atendimento.${t}`)).rows[0].n), 1, t)
  }
  await assert.rejects(comoAtendente(banco.pool, (tx) => tx.query('SELECT 1 FROM atendimento.config_ia')), negado)
  await assert.rejects(comoAtendente(banco.pool, (tx) => tx.query('UPDATE atendimento.conversas SET associado_id = 1')), negado)
  await assert.rejects(comoAtendente(banco.pool, (tx) =>
    tx.query("INSERT INTO atendimento.mensagens (conversa_id, autor, texto) VALUES ($1, 'associado', 'x')", [ana])), negado)
  await assert.rejects(comoAtendente(banco.pool, (tx) => tx.query("UPDATE atendimento.acordos SET estado = 'encerrado'")), negado)
})

test('o papel nao vaza para o proximo uso da conexao', async () => {
  await comoChat(banco.pool, joana, async () => {})
  await comoChat(banco.pool, joana, async () => { throw new Error('x') }).catch(() => {})
  const { rows } = await banco.pool.query("SELECT current_user u, coalesce(current_setting('app.conversa_id', true), '') c")
  assert.deepEqual(rows, [{ u: 'growth_api', c: '' }])
  const c = await banco.pool.connect()
  try {
    await c.query('BEGIN')
    await c.query('SET LOCAL ROLE growth_chat')
    assert.equal((await c.query('SELECT id FROM atendimento.conversas')).rowCount, 0)
    await c.query('ROLLBACK')
  } finally { c.release() }
})
