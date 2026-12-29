/**
 * Lista fechada: a URL nunca vem do navegador. Assim a tela nao serve para enviar a chave
 * a outro servidor nem para alcancar a rede interna.
 */
export const PROVEDORES = {
  openai: { nome: 'OpenAI', url: 'https://api.openai.com/v1', sugestao: 'gpt-6-luna' },
  gemini: { nome: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/', sugestao: 'gemini-3.5-flash-lite' },
  groq: { nome: 'Groq', url: 'https://api.groq.com/openai/v1', sugestao: 'openai/gpt-oss-120b' },
} as const

export type Provedor = keyof typeof PROVEDORES
export const NOMES_PROVEDORES = Object.keys(PROVEDORES) as [Provedor, ...Provedor[]]
