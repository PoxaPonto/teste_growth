import OpenAI from 'openai'
import { fetchExterno } from '../../lib/rede.ts'
import { descricaoDe } from './provedores.ts'
import type { ConfigIa } from './servico.ts'

type Corpo = Omit<OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, 'model'>

const RACIOCINIO = { reasoning_effort: 'none' }

/** Parametros que so alguns modelos aceitam. */
function parametrosDoModelo({ provedor, modelo }: ConfigIa): object {
  // O gpt-6-luna exige `none` para usar ferramentas neste formato.
  if (provedor === 'openai' && /^gpt-(5\.|6)/.test(modelo)) return RACIOCINIO
  if (provedor === 'deepseek') return { thinking: { type: 'disabled' } }
  return {}
}

/** Unico ponto que fala com o provedor, usado pelo agente, pelo teste de conexao e pelos evals. */
export function criarClienteIa(config: ConfigIa, fetch: typeof globalThis.fetch = fetchExterno) {
  const { url, campoLimite, limite } = descricaoDe(config.provedor)
  const baseURL = url ?? config.url_base
  if (!baseURL) throw new Error('IA: URL base ausente')
  const openai = new OpenAI({ apiKey: config.chave, baseURL, fetch, timeout: 20_000, maxRetries: 0, logLevel: 'off' })
  let campo: string = campoLimite
  let extras = parametrosDoModelo(config)

  return {
    async completar(corpo: Corpo, signal?: AbortSignal) {
      const pedir = () => openai.chat.completions.create(
        { model: config.modelo, ...corpo, [campo]: limite, ...extras }, { ...(signal && { signal }) })
      try {
        return await pedir()
      } catch (erro) {
        // Nem todo modelo da OpenAI aceita `none`; os que recusam ficam com o padrao deles.
        if (extras === RACIOCINIO && erro instanceof OpenAI.BadRequestError && /reasoning_effort/.test(erro.message)) {
          extras = {}
          return pedir()
        }
        // Em "outra API", so da para saber qual nome de limite ela aceita tentando.
        const outroCampo = config.provedor === 'outra' || config.provedor === 'openrouter'
        if (!outroCampo || !(erro instanceof OpenAI.BadRequestError) || !/max_(completion_)?tokens/.test(erro.message) || campo !== campoLimite) throw erro
        campo = 'max_completion_tokens'
        return pedir()
      }
    },
    listarModelos: async () => (await openai.models.list()).data.map((m) => m.id.replace(/^models\//, '')).sort(),
  }
}
