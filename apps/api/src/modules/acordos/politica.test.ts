import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avaliarParcelamento, montarPlano, type Debito } from './politica.ts'

const HOJE = '2026-12-28'
const debito = (boletoId: number, vencimento: string, total: number): Debito => ({ boletoId, vencimento, total })
const avaliar = (debitos: Debito[], acordo = false) => avaliarParcelamento(debitos, acordo, HOJE)

test('entrada de 30% arredonda para cima e a soma fecha no centavo', () => {
  // Total da conversa D3: o exemplo do PDF (183,71 + 3 x 142,89) soma 1 centavo a mais.
  const r = montarPlano(61237, 3)
  assert.deepEqual(r, { ok: true, plano: { total: 61237, entrada: 18372, parcelas: [14289, 14288, 14288] } })
})

test('todo plano aceito respeita a politica e soma o total', () => {
  for (let total = 14000; total <= 90000; total += 7) {
    for (const n of [1, 2, 3]) {
      const r = montarPlano(total, n)
      if (!r.ok) continue
      const { entrada, parcelas } = r.plano
      assert.equal(entrada + parcelas.reduce((a, b) => a + b, 0), total)
      assert.ok(entrada * 100 >= total * 30)
      assert.equal(parcelas.length, n)
      assert.ok(parcelas.every((p) => p >= 10000))
    }
  }
})

test('recusa 6x, 4 parcelas alem da entrada e quantidades sem sentido', () => {
  for (const n of [6, 4, 0, -1, 1.5]) {
    assert.deepEqual(montarPlano(100000, n), { ok: false, motivo: 'parcelas_invalidas' })
  }
})

test('entrada: um centavo abaixo do minimo recusa; acima, aceita', () => {
  assert.deepEqual(montarPlano(60000, 2, 17999), { ok: false, motivo: 'entrada_abaixo_do_minimo' })
  assert.equal(montarPlano(60000, 2, 18000).ok, true)
  assert.equal(montarPlano(60000, 2, 30000).ok, true)
})

test('parcela: R$ 100,00 aceita e R$ 99,99 recusa', () => {
  assert.equal(montarPlano(14286, 1).ok, true)
  assert.deepEqual(montarPlano(14285, 1), { ok: false, motivo: 'parcela_abaixo_do_minimo' })
  // Entrada alta demais tambem deixa a parcela abaixo do minimo.
  assert.deepEqual(montarPlano(60000, 3, 30001), { ok: false, motivo: 'parcela_abaixo_do_minimo' })
})

test('valor que nao e centavo inteiro e erro de programacao', () => {
  for (const v of [189.9, 0, -1, NaN]) assert.throws(() => montarPlano(v, 1), RangeError)
})

test('oferece so os planos que cabem no valor', () => {
  const um = avaliar([debito(1, '2026-12-10', 19700)])
  assert.equal(um.situacao, 'elegivel')
  assert.deepEqual(um.situacao === 'elegivel' && um.planos.map((p) => p.parcelas.length), [1])
  const tres = avaliar([debito(1, '2026-10-08', 19883), debito(2, '2026-11-08', 19687), debito(3, '2026-12-08', 19497)])
  assert.deepEqual(tres.situacao === 'elegivel' && tres.planos.map((p) => p.parcelas.length), [1, 2, 3])
})

test('divida pequena e recusada', () => {
  assert.deepEqual(avaliar([debito(1, '2026-12-03', 9245)]), { situacao: 'recusado', motivo: 'valor_insuficiente' })
})

test('so entra no acordo o que ja venceu', () => {
  const r = avaliar([debito(1, '2026-12-10', 30000), debito(2, HOJE, 30000), debito(3, '2027-01-04', 30000)])
  assert.ok(r.situacao === 'elegivel')
  assert.deepEqual(r.boletos, [1])
  assert.equal(r.total, 30000)
  for (const vazio of [[], [debito(2, HOJE, 30000)]]) {
    assert.deepEqual(avaliar(vazio), { situacao: 'recusado', motivo: 'sem_debito_vencido' })
  }
})

test('90 dias ainda pode; 91 vai para um atendente', () => {
  assert.equal(avaliar([debito(1, '2026-09-29', 30000)]).situacao, 'elegivel')
  assert.deepEqual(avaliar([debito(1, '2026-09-28', 30000), debito(2, '2026-12-10', 30000)]),
    { situacao: 'humano', motivo: 'atraso_acima_do_limite' })
})

test('acordo em andamento bloqueia um novo', () => {
  assert.deepEqual(avaliar([debito(1, '2026-12-10', 60000)], true), { situacao: 'recusado', motivo: 'acordo_em_andamento' })
})
