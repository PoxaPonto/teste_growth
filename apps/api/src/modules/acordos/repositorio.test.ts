import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { criarBancoDeTeste } from '../../db/banco-de-teste.ts'
import { temAcordoAtivo } from './repositorio.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
before(async () => { banco = await criarBancoDeTeste() })
after(() => banco?.remover())

const inserir = (associado: number, estado: string, erpId: number | null = null) => banco.pool.query(
  `INSERT INTO atendimento.acordos (associado_id, boletos, total, entrada, parcelas, calculado_em, estado, erp_acordo_id)
   VALUES ($1, '{1}', 60000, 18000, '{21000,21000}', '2026-12-28', $2, $3)`, [associado, estado, erpId])

test('proposta, recusado e encerrado nao bloqueiam; os demais bloqueiam', async () => {
  const casos: [string, boolean][] = [
    ['proposta', false], ['recusado', false], ['encerrado', false],
    ['enviando', true], ['criado', true], ['incerto', true],
  ]
  for (const [i, [estado, ativo]] of casos.entries()) {
    await inserir(i + 1, estado, estado === 'criado' ? 99 : null)
    assert.equal(await temAcordoAtivo(banco.pool, i + 1), ativo, estado)
  }
  assert.equal(await temAcordoAtivo(banco.pool, 999), false)
})

test('dois envios ao mesmo tempo: o banco aceita so um', async () => {
  const r = await Promise.allSettled([inserir(50, 'enviando'), inserir(50, 'enviando')])
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected'])
  const erro = r.find((x) => x.status === 'rejected') as PromiseRejectedResult
  assert.equal(erro.reason.constraint, 'acordo_ativo_unico')
})
