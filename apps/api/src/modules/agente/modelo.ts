import { setTimeout as esperar } from 'node:timers/promises'
import OpenAI from 'openai'
import { PROVEDORES } from '../configuracao/provedores.ts'
import type { ConfigIa } from '../configuracao/servico.ts'
import { classificarFalha, parametrosDoModelo } from '../configuracao/teste-conexao.ts'

export type MensagemIa = OpenAI.Chat.Completions.ChatCompletionMessageParam
export type FerramentaIa = OpenAI.Chat.Completions.ChatCompletionFunctionTool
export interface RespostaIa {
  mensagem: OpenAI.Chat.Completions.ChatCompletionMessage
  uso: { entrada: number; cache: number; saida: number }
}
export type Modelo = (mensagens: MensagemIa[], ferramentas: FerramentaIa[], sinal: AbortSignal) => Promise<RespostaIa>

/** Erro sem o texto do provedor, que pode citar parte da chave. */
export class ErroIa extends Error {}

const ESPERA_MAXIMA_MS = 15_000

/** Uma chamada ao modelo, com uma nova tentativa em limite de uso ou instabilidade. */
export function criarModelo(config: ConfigIa, { repetirNoLimite = true } = {}): Modelo {
  const cliente = new OpenAI({
    apiKey: config.chave, baseURL: PROVEDORES[config.provedor].url, timeout: 20_000, maxRetries: 0, logLevel: 'off',
  })
  return async (messages, tools, signal) => {
    for (let tentativa = 1; ; tentativa++) {
      try {
        const r = await cliente.chat.completions.create({
          model: config.modelo, messages, tools, max_completion_tokens: 700, ...parametrosDoModelo(config),
        }, { signal })
        const mensagem = r.choices[0]?.message
        if (!mensagem) throw new ErroIa('IA: resposta vazia')
        return {
          mensagem,
          uso: {
            entrada: r.usage?.prompt_tokens ?? 0,
            cache: r.usage?.prompt_tokens_details?.cached_tokens ?? 0,
            saida: r.usage?.completion_tokens ?? 0,
          },
        }
      } catch (erro) {
        if (erro instanceof ErroIa) throw erro
        const motivo = classificarFalha(erro)
        if (tentativa === 2 || signal.aborted || !(motivo === 'indisponivel' || (motivo === 'limite_atingido' && repetirNoLimite))) {
          throw new ErroIa(`IA: ${motivo}`)
        }
        const pedido = erro instanceof OpenAI.APIError ? Number(erro.headers?.get('retry-after')) * 1000 : 0
        await esperar(Math.min(pedido || (motivo === 'limite_atingido' ? 5000 : 500), ESPERA_MAXIMA_MS))
      }
    }
  }
}
