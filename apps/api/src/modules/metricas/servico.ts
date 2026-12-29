import type pg from 'pg'
import { custoEmReais, type Tokens } from '../configuracao/precos.ts'

/** Limites do teste: primeira resposta em ate 8 s e R$ 0,10 por conversa resolvida. */
export const LIMITES = { p95_ms: 8000, custo_por_resolvida: 0.1 }

/**
 * Resumo das conversas iniciadas no periodo. Resolvida: a IA respondeu, ninguem precisou
 * assumir, e a conversa terminou ou parou ha 30 minutos.
 */
export async function calcularMetricas(pool: pg.Pool, dias: number) {
  const PERIODO = "criada_em > now() - $1 * interval '1 day'"
  const [{ rows: [c] }, { rows: motivos }, { rows: uso }, { rows: [t] }] = await Promise.all([
    pool.query<{ iniciadas: number; verificadas: number; humano: number; resolvidas: number; na_fila: number }>(
      `SELECT count(*)::int AS iniciadas, count(verificada_em)::int AS verificadas,
         count(motivo_fila)::int AS humano, count(*) FILTER (WHERE modo = 'fila')::int AS na_fila,
         count(*) FILTER (WHERE motivo_fila IS NULL
           AND (modo = 'encerrada' OR ultima_atividade < now() - interval '30 minutes')
           AND EXISTS (SELECT 1 FROM atendimento.turnos_ia WHERE conversa_id = c.id))::int AS resolvidas
       FROM atendimento.conversas c WHERE ${PERIODO}`, [dias]),
    pool.query<{ motivo: string; total: number }>(
      `SELECT motivo_fila AS motivo, count(*)::int AS total FROM atendimento.conversas
       WHERE motivo_fila IS NOT NULL AND ${PERIODO} GROUP BY 1 ORDER BY 2 DESC, 1`, [dias]),
    pool.query<Tokens & { modelo: string; bloqueados: number }>(
      `SELECT t.modelo, sum(t.tokens_entrada)::int AS entrada, sum(t.tokens_cache)::int AS cache, sum(t.tokens_saida)::int AS saida,
         sum(t.valores_bloqueados)::int AS bloqueados
       FROM atendimento.turnos_ia t JOIN atendimento.conversas c ON c.id = t.conversa_id
       WHERE c.${PERIODO} GROUP BY 1 ORDER BY 1`, [dias]),
    // Da ultima mensagem do associado ate a resposta. O aviso "ainda estou consultando" nao conta.
    pool.query<{ respostas: number; p50: number | null; p95: number | null }>(
      `SELECT count(*)::int AS respostas,
         percentile_disc(0.5) WITHIN GROUP (ORDER BY ms) AS p50, percentile_disc(0.95) WITHIN GROUP (ORDER BY ms) AS p95
       FROM (
         SELECT m.autor, lag(m.autor) OVER w AS antes, lag(m.criada_em) OVER w > c.verificada_em AS depois_de_verificar,
           (extract(epoch FROM m.criada_em - lag(m.criada_em) OVER w) * 1000)::float8 AS ms
         FROM atendimento.mensagens m JOIN atendimento.conversas c ON c.id = m.conversa_id
         WHERE m.autor <> 'sistema' AND NOT m.identificacao AND c.${PERIODO}
         WINDOW w AS (PARTITION BY m.conversa_id ORDER BY m.id)) r
       WHERE autor = 'bot' AND antes = 'associado' AND depois_de_verificar`, [dias]),
  ])
  const custos = uso.map((u) => custoEmReais(u.modelo, u))
  const custo = custos.includes(null) ? null : (custos as number[]).reduce((a, b) => a + b, 0)
  return {
    dias, limites: LIMITES,
    conversas: c!,
    motivos,
    tempo: { respostas: t!.respostas, p50_ms: t!.p50, p95_ms: t!.p95 },
    custo: { total: custo, por_resolvida: custo !== null && c!.resolvidas ? custo / c!.resolvidas : null },
    modelos: uso.map((u, i) => ({ modelo: u.modelo, tokens: u.entrada + u.saida, custo: custos[i]! })),
    respostas_bloqueadas: uso.reduce((n, u) => n + u.bloqueados, 0),
  }
}
