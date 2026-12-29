import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchExterno, ipPublico, resolverSoPublico, urlExterna } from './rede.ts'

test('so endereco publico com HTTPS', () => {
  assert.equal(urlExterna('https://api.exemplo.com/v1/'), 'https://api.exemplo.com/v1')
  assert.equal(urlExterna('https://8.8.8.8/v1'), 'https://8.8.8.8/v1')
  for (const u of ['http://api.exemplo.com', 'https://localhost', 'https://db', 'https://x.internal', 'https://10.0.0.1', 'https://2130706433', 'https://0x7f.1',
    'https://[::1]', 'https://[::ffff:127.0.0.1]', 'https://[fd00::1]', 'https://a:b@api.exemplo.com', 'https://api.exemplo.com?x=1', 'file:///c', 'nada']) {
    assert.equal(urlExterna(u), null, u)
  }
  assert.deepEqual(['1.1.1.1', '192.168.0.9', '100.64.0.1', '2606:4700::1', 'fe80::1', '2002:7f00:1::'].map(ipPublico), [true, false, false, true, false, false])
})

test('nome que aponta para a rede interna e recusado na conexao', async () => {
  const erro = await new Promise<NodeJS.ErrnoException | null>((ok) => resolverSoPublico('localhost', { all: true }, (e) => ok(e)))
  assert.equal(erro?.code, 'EINTERNO')
  await assert.rejects(fetchExterno('https://localhost:5434/'), (e: Error) => (e.cause as { code?: string })?.code === 'EINTERNO')
})
