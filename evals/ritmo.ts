import { setTimeout as esperar } from 'node:timers/promises'
import { criarModelo, ErroIa, type Modelo } from '../apps/api/src/modules/agente/modelo.ts'
import type { ConfigIa } from '../apps/api/src/modules/configuracao/servico.ts'

const TENTATIVAS = 4

export interface Espera {
  /** Tempo parado por causa do limite do plano. */
  ms: number
  /** Duracao de cada chamada bem sucedida ao provedor. */
  chamadas: number[]
}

/** Espaca as chamadas para caber no plano gratuito e soma em `espera` o tempo que isso custou. */
export function criarRitmo(porMinuto: number) {
  const intervalo = 60_000 / porMinuto
  let proxima = 0
  return (config: ConfigIa, espera: Espera): Modelo => {
    const modelo = criarModelo(config, { repetirNoLimite: false })
    return async (mensagens, ferramentas, sinal) => {
      for (let tentativa = 1; ; tentativa++) {
        const inicio = performance.now()
        const vez = Math.max(inicio, proxima)
        proxima = vez + intervalo
        if (vez > inicio) await esperar(vez - inicio)
        espera.ms += performance.now() - inicio
        const chamada = performance.now()
        try {
          const resposta = await modelo(mensagens, ferramentas, sinal)
          espera.chamadas.push(performance.now() - chamada)
          return resposta
        } catch (erro) {
          if (!(erro instanceof ErroIa) || erro.message !== 'IA: limite_atingido' || tentativa === TENTATIVAS) throw erro
          proxima = Math.max(proxima, performance.now() + 15_000)
          espera.ms += performance.now() - chamada
        }
      }
    }
  }
}
export type Ritmo = ReturnType<typeof criarRitmo>
