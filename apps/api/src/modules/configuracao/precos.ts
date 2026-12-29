import { readFileSync } from 'node:fs'

interface Preco { entrada: number; cache: number; saida: number }
interface Tabela { cambio: number; recomendado: string; usd_por_milhao: Record<string, Preco | undefined> }
export interface Tokens { entrada: number; cache: number; saida: number }

/** Precos publicos com fonte e data, usados pelos evals e pela tela de metricas. */
export const PRECOS = JSON.parse(readFileSync(new URL('./precos.json', import.meta.url), 'utf8')) as Tabela

/** Custo em reais. null: modelo sem preco cadastrado. */
export function custoEmReais(modelo: string, t: Tokens) {
  const p = PRECOS.usd_por_milhao[modelo]
  return p ? ((t.entrada - t.cache) * p.entrada + t.cache * p.cache + t.saida * p.saida) / 1e6 * PRECOS.cambio : null
}
