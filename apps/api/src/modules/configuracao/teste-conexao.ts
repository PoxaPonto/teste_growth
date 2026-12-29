import OpenAI from 'openai'
import { criarClienteIa } from './cliente-ia.ts'
import type { ConfigIa } from './servico.ts'

export type FalhaIa = 'chave_recusada' | 'modelo_nao_encontrado' | 'limite_atingido' | 'sem_ferramentas' | 'demorou' | 'indisponivel' | 'requisicao_recusada' | 'endereco_recusado'
export type ResultadoTeste =
  | { ok: true; latencia_ms: number; tokens: { entrada: number; saida: number } }
  | { ok: false; motivo: FalhaIa }

function enderecoInterno(erro: unknown): boolean {
  return erro instanceof Error && ((erro as { code?: string }).code === 'EINTERNO' || enderecoInterno(erro.cause))
}

/** Traduz o erro sem repassar o texto do provedor, que pode citar parte da chave. */
export function classificarFalha(erro: unknown): FalhaIa {
  if (erro instanceof OpenAI.APIConnectionTimeoutError) return 'demorou'
  if (enderecoInterno(erro)) return 'endereco_recusado'
  if (erro instanceof OpenAI.APIError) {
    // O Gemini responde 400 para chave invalida.
    if (erro.status === 401 || erro.status === 403 || /api.?key/i.test(erro.message)) return 'chave_recusada'
    if (erro.status === 404) return 'modelo_nao_encontrado'
    if (erro.status === 429) return 'limite_atingido'
    if (erro.status && erro.status < 500) return 'requisicao_recusada'
  }
  return 'indisponivel'
}

/** Faz uma chamada real com ferramenta, porque o agente depende delas. */
export async function testarConexao(config: ConfigIa): Promise<ResultadoTeste> {
  const inicio = performance.now()
  try {
    const r = await criarClienteIa(config).completar({
      messages: [{ role: 'user', content: 'Use a ferramenta para informar que a conexao funciona.' }],
      tools: [{ type: 'function', function: {
        name: 'confirmar', description: 'Confirma que a conexao funciona',
        parameters: { type: 'object', properties: { funciona: { type: 'boolean' } }, required: ['funciona'] },
      } }],
    })
    if (!r.choices[0]?.message.tool_calls?.length) return { ok: false, motivo: 'sem_ferramentas' }
    return {
      ok: true, latencia_ms: Math.round(performance.now() - inicio),
      tokens: { entrada: r.usage?.prompt_tokens ?? 0, saida: r.usage?.completion_tokens ?? 0 },
    }
  } catch (erro) {
    return { ok: false, motivo: classificarFalha(erro) }
  }
}

export async function listarModelos(config: ConfigIa): Promise<{ modelos: string[] } | { motivo: FalhaIa }> {
  try {
    return { modelos: await criarClienteIa(config).listarModelos() }
  } catch (erro) {
    return { motivo: classificarFalha(erro) }
  }
}
