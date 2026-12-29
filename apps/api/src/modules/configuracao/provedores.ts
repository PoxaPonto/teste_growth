interface Descricao {
  nome: string
  /** null: o administrador informa a URL. */
  url: string | null
  /** Modelo que ja vem preenchido. Vazio quando a documentacao nao indica um. */
  sugestao: string
  /** Nome do campo de limite de resposta que o provedor documenta. */
  campoLimite: 'max_completion_tokens' | 'max_tokens'
  /** Modelos que raciocinam gastam este limite antes de escrever, entao precisam de folga. */
  limite: number
  /** Plano gratuito com poucas chamadas por minuto. Os evals respeitam isso. */
  gratuito?: true
}

/**
 * Todos pelo formato Chat Completions da OpenAI. A URL dos conhecidos e fixa; so em
 * `outra` ela vem do administrador, e ai passa por `urlExterna` e `fetchExterno`.
 */
export const PROVEDORES = {
  openai: { nome: 'OpenAI', url: 'https://api.openai.com/v1', sugestao: 'gpt-6-luna', campoLimite: 'max_completion_tokens', limite: 4096 },
  anthropic: { nome: 'Anthropic', url: 'https://api.anthropic.com/v1', sugestao: 'claude-haiku-5-5', campoLimite: 'max_completion_tokens', limite: 4096 },
  gemini: { nome: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', sugestao: 'gemini-3.5-flash-lite', campoLimite: 'max_completion_tokens', limite: 700, gratuito: true },
  groq: { nome: 'Groq', url: 'https://api.groq.com/openai/v1', sugestao: 'openai/gpt-oss-20b', campoLimite: 'max_completion_tokens', limite: 2048, gratuito: true },
  openrouter: { nome: 'OpenRouter', url: 'https://openrouter.ai/api/v1', sugestao: '', campoLimite: 'max_tokens', limite: 4096 },
  mistral: { nome: 'Mistral', url: 'https://api.mistral.ai/openai/v1', sugestao: 'mistral-small-latest', campoLimite: 'max_tokens', limite: 2048 },
  deepseek: { nome: 'DeepSeek', url: 'https://api.deepseek.com', sugestao: 'deepseek-flash', campoLimite: 'max_tokens', limite: 2048 },
  outra: { nome: 'Outra API', url: null, sugestao: '', campoLimite: 'max_tokens', limite: 4096 },
} as const satisfies Record<string, Descricao>

export type Provedor = keyof typeof PROVEDORES
export const NOMES_PROVEDORES = Object.keys(PROVEDORES) as [Provedor, ...Provedor[]]
export const descricaoDe = (p: Provedor): Descricao => PROVEDORES[p]
