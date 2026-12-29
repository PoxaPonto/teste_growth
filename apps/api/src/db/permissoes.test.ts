import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { criarBancoDeTeste } from './banco-de-teste.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
before(async () => { banco = await criarBancoDeTeste() })
after(() => banco.remover())
const negado = { code: '42501' }

test('a API nao le nem altera o ERP', async () => {
  await assert.rejects(banco.pool.query('SELECT * FROM erp.boletos'), negado)
  await assert.rejects(banco.pool.query("UPDATE erp.boletos SET status = 'pago'"), negado)
  await assert.rejects(banco.pool.query('SELECT * FROM public.migracoes'), negado)
})

test('o ERP nao le o atendimento', () =>
  assert.rejects(banco.poolErp.query('SELECT * FROM atendimento.config_ia'), negado))

test('nenhum dos dois administra o banco', async () => {
  for (const p of [banco.pool, banco.poolErp]) {
    await assert.rejects(p.query('CREATE TABLE atendimento.x (id int)'), negado)
    await assert.rejects(p.query('CREATE ROLE intruso'), negado)
  }
  const { rows } = await banco.dono.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('growth_api', 'growth_erp')")
  assert.deepEqual(rows, [{ rolsuper: false, rolbypassrls: false }, { rolsuper: false, rolbypassrls: false }])
})
