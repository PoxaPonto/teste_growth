import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { criarClienteErp, ErroErp } from './cliente.ts'

const JOANA = { id: 2, nome: 'Joana', cpf: '98765432100', data_nascimento: '1990-09-02', veiculos: [] }

/** Responde com cada status da lista, em ordem; `null` nao responde. */
async function comErp(status: (number | null)[], usar: (url: string, chamadas: () => number) => Promise<void>, corpo: unknown = JOANA) {
  let n = 0
  const tratar: RequestListener = (_req, res) => {
    const s = status[n++]
    if (s) res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(corpo))
  }
  const servidor = createServer(tratar)
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  try {
    await usar(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, () => n)
  } finally {
    servidor.closeAllConnections()
    servidor.close()
  }
}
const rapido = { timeoutMs: 300, esperaRepeticaoMs: 1 }

test('repete uma vez depois de um 503', () => comErp([503, 200], async (url, chamadas) => {
  assert.equal((await criarClienteErp(url, rapido).buscarAssociado('98765432100'))?.nome, 'Joana')
  assert.equal(chamadas(), 2)
}))

test('duas falhas viram ErroErp, nunca "nao encontrado"', () => comErp([500, 503], async (url, chamadas) => {
  await assert.rejects(criarClienteErp(url, rapido).buscarAssociado('98765432100'), (e: Error) =>
    e instanceof ErroErp && !e.message.includes('98765432100'))
  assert.equal(chamadas(), 2)
}))

test('404 e nao encontrado, sem repetir', () => comErp([404], async (url, chamadas) => {
  assert.equal(await criarClienteErp(url, rapido).buscarAssociado('1'), null)
  assert.equal(chamadas(), 1)
}))

test('demora nao e repetida', () => comErp([null, 200], async (url, chamadas) => {
  await assert.rejects(criarClienteErp(url, rapido).buscarAssociado('1'), ErroErp)
  assert.equal(chamadas(), 1)
}))

test('resposta fora do formato e erro', () => comErp([200], async (url) => {
  await assert.rejects(criarClienteErp(url, rapido).buscarAssociado('1'), ErroErp)
}, { id: 'x' }))
