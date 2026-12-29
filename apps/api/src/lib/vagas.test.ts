import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { criarVagas, SemVaga } from './vagas.ts'

test('nunca passa do total, atende por ordem e libera a vaga mesmo com erro', async () => {
  const usar = criarVagas(2, 1000)
  let agora = 0, pico = 0
  const ordem: number[] = []
  const tarefa = (n: number) => async () => {
    pico = Math.max(pico, ++agora)
    ordem.push(n)
    await esperar(10)
    agora--
    if (n === 1) throw new Error('falhou')
  }
  const r = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((n) => usar(tarefa(n), n === 5)))
  assert.equal(pico, 2)
  assert.equal(r.filter((x) => x.status === 'rejected').length, 1)
  // A tarefa 5 tem prioridade: passa na frente de quem ja esperava.
  assert.deepEqual(ordem, [0, 1, 5, 2, 3, 4])
})

test('sem vaga a tempo: desiste sem comecar, e a fila continua andando', async () => {
  const usar = criarVagas(1, 20)
  const longa = usar(() => esperar(60))
  let comecou = false
  await assert.rejects(usar(async () => { comecou = true }), SemVaga)
  assert.equal(comecou, false)
  await longa
  assert.equal(await usar(async () => 'ok'), 'ok')
})
