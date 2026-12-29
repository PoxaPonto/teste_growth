import { setTimeout as esperar } from 'node:timers/promises'
import { z } from 'zod'

/** O ERP falhou, demorou ou respondeu algo inesperado. Nunca significa "nao encontrado". */
export class ErroErp extends Error {}

const esquemaAssociado = z.object({
  id: z.number().int(),
  nome: z.string(),
  cpf: z.string(),
  data_nascimento: z.string(),
  veiculos: z.array(z.object({ placa: z.string(), modelo: z.string() })),
})
export type Associado = z.infer<typeof esquemaAssociado>

export interface ClienteErp {
  buscarAssociado(cpf: string): Promise<Associado | null>
}

interface Opcoes { timeoutMs?: number; esperaRepeticaoMs?: number }

export function criarClienteErp(urlBase: string, opcoes: Opcoes = {}): ClienteErp {
  // Os picos do ERP chegam a 10 s.
  const { timeoutMs = 12_000, esperaRepeticaoMs = 200 } = opcoes

  /** So para consultas: repete uma vez em 5xx ou queda de conexao. Devolve null em 404. */
  async function consultar<T>(caminho: string, esquema: z.ZodType<T>): Promise<T | null> {
    for (let tentativa = 1; ; tentativa++) {
      let resposta: Response | undefined
      let demorou = false
      try {
        resposta = await fetch(urlBase + caminho, { signal: AbortSignal.timeout(timeoutMs) })
        if (resposta.status === 404) return null
        if (resposta.ok) {
          const corpo = esquema.safeParse(await resposta.json())
          if (corpo.success) return corpo.data
          throw new ErroErp('Resposta do ERP fora do formato')
        }
      } catch (erro) {
        if (erro instanceof ErroErp) throw erro
        demorou = (erro as Error).name === 'TimeoutError'
      }
      const repetir = !demorou && (!resposta || resposta.ok || resposta.status >= 500)
      // A mensagem nao leva o caminho, que pode conter CPF.
      if (!repetir || tentativa === 2) throw new ErroErp(demorou ? 'ERP demorou demais' : 'ERP indisponivel')
      await esperar(esperaRepeticaoMs)
    }
  }

  return {
    buscarAssociado: (cpf) => consultar(`/associados?cpf=${encodeURIComponent(cpf)}`, esquemaAssociado),
  }
}
