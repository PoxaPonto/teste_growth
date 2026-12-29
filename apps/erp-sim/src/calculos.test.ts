import assert from 'node:assert/strict'
import { test } from 'node:test'
import { somarMeses } from './datas.ts'
import { calcularEncargos } from './encargos.ts'
import { gerarLinhaDigitavel } from './linha-digitavel.ts'
import { ASSOCIADOS } from './seed.ts'

test('encargos seguem a tabela C4', () => {
  // 189,90 com 30 dias: multa 3,798 e juros 1,899.
  assert.deepEqual(calcularEncargos(18990, '2026-11-28', '2026-12-28'), { multa: 380, juros: 190, total: 19560 })
})

test('sem atraso nao ha encargos', () => {
  for (const vencimento of ['2026-12-28', '2027-01-10']) {
    assert.deepEqual(calcularEncargos(18990, vencimento, '2026-12-28'), { multa: 0, juros: 0, total: 18990 })
  }
})

test('somar meses respeita o fim do mes e a virada do ano', () => {
  assert.equal(somarMeses('2026-12-31', 2), '2027-02-28')
  assert.equal(somarMeses('2026-01-15', -2), '2025-11-15')
})

test('linha digitavel tem 47 digitos e termina no valor', () => {
  const digitos = gerarLinhaDigitavel(7, 18990, '2026-12-31').replace(/\D/g, '')
  assert.equal(digitos.length, 47)
  assert.ok(digitos.endsWith('0000018990'))
})

test('os 10 CPFs ficticios tem digitos validos', () => {
  assert.equal(ASSOCIADOS.length, 10)
  for (const { cpf } of ASSOCIADOS) {
    for (const n of [9, 10]) {
      const soma = [...cpf.slice(0, n)].reduce((s, d, i) => s + Number(d) * (n + 1 - i), 0)
      assert.equal(((soma * 10) % 11) % 10, Number(cpf[n]), cpf)
    }
  }
})
