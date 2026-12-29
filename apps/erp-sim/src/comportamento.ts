import { z } from 'zod'

/** Controles do simulador: lentidao, falhas e o caso ambiguo do acordo. */
export const esquemaComportamento = z.strictObject({
  latencia_valor_ms: z.number().int().min(0).max(15_000),
  latencia_demais_ms: z.number().int().min(0).max(15_000),
  taxa_falha: z.number().min(0).max(1),
  taxa_pico: z.number().min(0).max(1),
  latencia_pico_ms: z.number().int().min(0).max(15_000),
  acordo_grava_sem_responder: z.boolean(),
})
export type Comportamento = z.infer<typeof esquemaComportamento>

export const COMPORTAMENTO_PADRAO: Comportamento = {
  latencia_valor_ms: 3000,
  latencia_demais_ms: 200,
  taxa_falha: 0.02,
  taxa_pico: 0.02,
  latencia_pico_ms: 10_000,
  acordo_grava_sem_responder: false,
}
