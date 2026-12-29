import assert from 'node:assert/strict'
import { test } from 'node:test'
import { criarClienteIa } from './cliente-ia.ts'
import { NOMES_PROVEDORES, type Provedor } from './provedores.ts'
import { classificarFalha } from './teste-conexao.ts'

type Pedido = { url: string; chave: string | null; corpo: Record<string, unknown> }
/** Provedor simulado: guarda o pedido e responde no formato da OpenAI. */
function simulado(responder: (p: Pedido) => Response = () => Response.json({ choices: [{ message: { role: 'assistant', content: 'oi' } }] })) {
  const pedidos: Pedido[] = []
  const fetch = (async (url: string, o: RequestInit) => {
    const p = { url: String(url), chave: new Headers(o.headers).get('authorization'), corpo: JSON.parse(String(o.body)) }
    pedidos.push(p)
    return responder(p)
  }) as unknown as typeof globalThis.fetch
  return { pedidos, fetch }
}
const config = (provedor: Provedor, modelo = 'm') => ({ provedor, modelo, chave: 'k', url_base: provedor === 'outra' ? 'https://api.exemplo.com/v1' : null })
const corpo = { messages: [{ role: 'user' as const, content: 'oi' }] }

test('cada provedor recebe a URL, a chave e os parametros que documenta', async () => {
  const visto: Record<string, [string, string[]]> = {}
  for (const p of NOMES_PROVEDORES) {
    const s = simulado()
    await criarClienteIa(config(p, p === 'openai' ? 'gpt-6-luna' : 'm'), s.fetch).completar(corpo)
    assert.equal(s.pedidos[0]!.chave, 'Bearer k')
    visto[p] = [s.pedidos[0]!.url, Object.keys(s.pedidos[0]!.corpo).filter((k) => k !== 'model' && k !== 'messages')]
  }
  assert.deepEqual(visto, {
    openai: ['https://api.openai.com/v1/chat/completions', ['max_completion_tokens', 'reasoning_effort']],
    anthropic: ['https://api.anthropic.com/v1/chat/completions', ['max_completion_tokens']],
    gemini: ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', ['max_completion_tokens']],
    groq: ['https://api.groq.com/openai/v1/chat/completions', ['max_completion_tokens']],
    openrouter: ['https://openrouter.ai/api/v1/chat/completions', ['max_tokens']],
    mistral: ['https://api.mistral.ai/openai/v1/chat/completions', ['max_tokens']],
    deepseek: ['https://api.deepseek.com/chat/completions', ['max_tokens', 'thinking']],
    outra: ['https://api.exemplo.com/v1/chat/completions', ['max_tokens']],
  })
})

test('outra API que so aceita max_completion_tokens: troca uma vez e lembra', async () => {
  const s = simulado((p) => 'max_tokens' in p.corpo
    ? Response.json({ error: { message: "Unsupported parameter: 'max_tokens'" } }, { status: 400 })
    : Response.json({ choices: [{ message: { role: 'assistant', content: 'oi' } }] }))
  const ia = criarClienteIa(config('outra'), s.fetch)
  await ia.completar(corpo)
  await ia.completar(corpo)
  assert.deepEqual(s.pedidos.map((p) => 'max_tokens' in p.corpo), [true, false, false])
})

test('falhas viram motivos, sem o texto do provedor', async () => {
  for (const [status, motivo] of [[401, 'chave_recusada'], [404, 'modelo_nao_encontrado'], [429, 'limite_atingido'], [400, 'requisicao_recusada'], [503, 'indisponivel']] as const) {
    const s = simulado(() => Response.json({ error: { message: 'x' } }, { status }))
    await criarClienteIa(config('anthropic'), s.fetch).completar(corpo).then(() => assert.fail(), (e) => assert.equal(classificarFalha(e), motivo))
  }
})

test('OpenAI: modelo que recusa `none` e tentado de novo sem o parametro, e isso e lembrado', async () => {
  const s = simulado((p) => 'reasoning_effort' in p.corpo
    ? Response.json({ error: { message: "Unsupported value: 'reasoning_effort' does not support 'none'" } }, { status: 400 })
    : Response.json({ choices: [{ message: { role: 'assistant', content: 'oi' } }] }))
  const ia = criarClienteIa(config('openai', 'gpt-6.2-sol'), s.fetch)
  await ia.completar(corpo)
  await ia.completar(corpo)
  assert.deepEqual(s.pedidos.map((p) => 'reasoning_effort' in p.corpo), [true, false, false])
  const antigo = simulado()
  await criarClienteIa(config('openai', 'gpt-4o-mini'), antigo.fetch).completar(corpo)
  assert.ok(!('reasoning_effort' in antigo.pedidos[0]!.corpo))
})
