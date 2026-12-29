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

const PEDIDO = { associadoId: 2, boletos: [1], parcelas: 1, entrada: 5000 }
test('acordo: um unico POST; 5xx, demora e resposta ilegivel sao incertos; 4xx e recusa', async () => {
  for (const [status, situacao] of [[503, 'incerto'], [null, 'incerto'], [201, 'incerto'], [422, 'recusado']] as const) {
    await comErp([status, 201], async (url, chamadas) => {
      assert.equal((await criarClienteErp(url, rapido).criarAcordo(PEDIDO)).situacao, situacao, String(status))
      assert.equal(chamadas(), 1)
    })
  }
})

test('valores viram centavos inteiros e PDF de outro endereco e recusado', () => comErp([200],
  async (url) => {
    const erp = criarClienteErp(url, rapido)
    assert.equal((await erp.valorAtualizado(1))?.total, 19883)
    await assert.rejects(erp.baixarPdf('http://169.254.169.254/x.pdf'), ErroErp)
  }, { valor_original: 189.9, multa: 3.8, juros: 5.13, total: 198.83, calculado_em: 'x' }))

test('teto de chamadas: nunca passa do total; sem vaga, o acordo nem sai daqui', async () => {
  let agora = 0, pico = 0, acordos = 0
  const servidor = createServer((req, res) => {
    pico = Math.max(pico, ++agora)
    if (req.method === 'POST') acordos++
    setTimeout(() => { agora--; res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(JOANA)) }, 60)
  })
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
  try {
    const erp = criarClienteErp(url, { simultaneas: 2 })
    await Promise.all(Array.from({ length: 6 }, () => erp.buscarAssociado('1')))
    assert.equal(pico, 2)
    const lotado = criarClienteErp(url, { simultaneas: 1, esperaVagaMs: 10 })
    const [primeira, segunda, acordo] = await Promise.allSettled([lotado.buscarAssociado('1'), lotado.buscarAssociado('1'), lotado.criarAcordo(PEDIDO)])
    assert.equal(primeira.status, 'fulfilled')
    assert.ok(segunda.status === 'rejected' && segunda.reason instanceof ErroErp)
    assert.deepEqual(acordo.status === 'fulfilled' && acordo.value, { situacao: 'recusado' })
    assert.equal(acordos, 0)
  } finally {
    servidor.close()
  }
})
