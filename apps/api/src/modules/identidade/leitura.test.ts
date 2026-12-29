import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lerIdentificacao as ler } from './leitura.ts'

test('le CPF e data em varios formatos, juntos ou separados', () => {
  for (const t of ['987.654.321-00, 02/09/1990', '98765432100 02091990', 'cpf 987 654 321 00 nasci em 2 de setembro de 1990', '02-09-1990 987.654.321-00', 'CPF: 98765432100\nData: 2/9/1990']) {
    const l = ler(t)
    assert.deepEqual([l.cpf, l.nascimento, l.temPedido, l.problema], ['98765432100', '1990-09-02', false, null], t)
    assert.doesNotMatch(l.mascarado, /987|1990/, t)
  }
})

test('separa pedido de cumprimento e dos dados', () => {
  for (const t of ['oi', 'bom dia', 'meu cpf é 987.654.321-00', 'sou eu', '02/09/1990 obrigado']) assert.equal(ler(t).temPedido, false, t)
  for (const t of ['preciso do boleto', 'oi, quanto devo? cpf 98765432100', 'bateram no meu carro']) assert.equal(ler(t).temPedido, true, t)
  // O mes do boleto nao e escondido.
  assert.equal(ler('quero o boleto de 12/2026').mascarado, 'quero o boleto de 12/2026')
  assert.deepEqual([ler('o boleto que venceu 08/12/2026').nascimento, ler('o boleto que venceu 08/12/2026').mascarado], [null, 'o boleto que venceu 08/12/2026'])
})

test('aponta o que esta errado sem inventar', () => {
  assert.equal(ler('555.666.777-88').problema, 'cpf_invalido')
  assert.equal(ler('987654321').problema, 'numeros')
  assert.equal(ler('31/02/1990').problema, 'data_invalida')
  assert.equal(ler('02/09/90').problema, 'ano_incompleto')
  assert.doesNotMatch(ler('liga no 11 98765-4321').mascarado, /98765/)
})
