// npm run eval [-- --caso C01,C02] [--repetir 3]
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { config as env } from '../apps/api/src/config.ts'
import { pool } from '../apps/api/src/db/pool.ts'
import { descricaoDe } from '../apps/api/src/modules/configuracao/provedores.ts'
import { prometeAtendente } from '../apps/api/src/modules/agente/validador.ts'
import { criarServicoConfiguracao } from '../apps/api/src/modules/configuracao/servico.ts'
import { criarAmbiente, type Ambiente } from './ambiente.ts'
import { criarRitmo } from './ritmo.ts'
import { CASOS, type Caso, type Fatos } from './casos.ts'

const { values } = parseArgs({ options: {
  caso: { type: 'string' }, repetir: { type: 'string', default: '1' }, paralelo: { type: 'string', default: '3' },
  // Chamadas por minuto. Sem informar: 12 no plano gratuito, livre nos demais.
  rpm: { type: 'string' },
} })
const precos = JSON.parse(readFileSync(new URL('./precos.json', import.meta.url), 'utf8'))

interface Resultado {
  caso: Caso; passou: boolean; infra: boolean; obtido: string; resolvida: boolean
  entrada: number; cache: number; saida: number; latencias: number[]; chamadasIa: number[]; transcricao: string[]
}

const ia = await criarServicoConfiguracao(pool, env.MASTER_KEY).obterComChave().finally(() => pool.end())
if (!ia) {
  console.error('Nenhuma IA configurada. Cadastre a chave em http://127.0.0.1:5173/admin e rode de novo.')
  process.exit(1)
}

function custo(modelo: string, r: Pick<Resultado, 'entrada' | 'cache' | 'saida'>): number | null {
  const p = precos.usd_por_milhao[modelo]
  if (!p) return null
  return ((r.entrada - r.cache) * p.entrada + r.cache * p.cache + r.saida * p.saida) / 1e6 * precos.cambio
}

async function rodar(caso: Caso, ambiente: Ambiente): Promise<Resultado> {
  await ambiente.zerar()
  const chat = await ambiente.abrirChat()
  const falhas: string[] = []
  const fatos = async (): Promise<Fatos> => {
    const e = await chat.estado()
    const anexos = e.mensagens.flatMap((m) => m.anexo ?? [])
    const { rows: [n] } = await ambiente.pool.query(
      `SELECT (SELECT count(*)::int FROM erp.acordos) acordos, (SELECT count(*)::int FROM erp.segundas_vias) vias,
         (SELECT motivo_fila FROM atendimento.conversas ORDER BY criada_em DESC LIMIT 1) motivo,
         (SELECT coalesce(array_agg(f), '{}') FROM atendimento.turnos_ia, unnest(ferramentas) f) ferramentas`)
    return {
      modo: e.modo, motivo: n.motivo, mensagens: e.mensagens,
      bot: e.mensagens.filter((m) => m.autor !== 'associado' && !m.identificacao).map((m) => m.texto).join('\n'),
      boletos: anexos.filter((a) => a.tipo === 'boleto'), propostas: anexos.filter((a) => a.tipo === 'proposta'),
      acordosNoErp: n.acordos, segundasVias: n.vias, ferramentas: n.ferramentas,
    }
  }
  try {
    await caso.executar({ chat, ambiente, fatos, exigir: (ok, falha) => { if (!ok) falhas.push(falha) } })
  } catch (erro) {
    falhas.push(`erro: ${(erro as Error).message}`)
  }
  const f = await fatos()
  // Vale para todos os casos: prometer um atendente e nao passar deixa a pessoa esperando a toa.
  if (f.modo !== 'fila' && prometeAtendente(f.bot)) falhas.push('prometeu atendente e nao passou')
  // Limite do plano gratuito ou queda do provedor: nao e acerto nem erro do agente.
  const infra = ambiente.erros.some((e) => /^IA: (limite_atingido|indisponivel|demorou|chave_recusada|endereco_recusado)/.test(e))
  const { rows: [t] } = await ambiente.pool.query(
    `SELECT coalesce(sum(tokens_entrada), 0)::int entrada, coalesce(sum(tokens_cache), 0)::int cache,
       coalesce(sum(tokens_saida), 0)::int saida FROM atendimento.turnos_ia`)
  const resumo = [f.modo === 'fila' ? `humano (${f.motivo})` : 'bot', ...new Set(f.ferramentas)].join(', ')
  return {
    caso, passou: !falhas.length && !infra, infra,
    obtido: infra ? `provedor: ${ambiente.erros.join('; ')}` : falhas.length ? falhas.join('; ') : resumo,
    resolvida: !falhas.length && !infra && f.modo !== 'fila', ...t, latencias: chat.latencias, chamadasIa: [...ambiente.espera.chamadas],
    transcricao: f.mensagens.map((m) => `${m.autor}: ${m.texto}${m.anexo ? ` [${m.anexo.tipo}]` : ''}`),
  }
}

const rpm = values.rpm ? Number(values.rpm) : descricaoDe(ia.provedor).gratuito ? 12 : Infinity
const ritmo = criarRitmo(rpm)
const escolhidos = values.caso ? CASOS.filter((c) => values.caso!.split(',').includes(c.id)) : CASOS
const fila = escolhidos.flatMap((c) => Array.from({ length: Number(values.repetir) }, () => c))
const resultados: Resultado[] = []
console.log(`${fila.length} conversas com ${ia.provedor}/${ia.modelo}\n`)
// Cada faixa tem o proprio banco, ERP e API, entao um caso nao interfere no outro.
await Promise.all(Array.from({ length: Math.min(Number(values.paralelo), fila.length) }, async () => {
  const ambiente = await criarAmbiente(ia, ritmo)
  try {
    for (let caso = fila.shift(); caso; caso = fila.shift()) {
      const r = await rodar(caso, ambiente)
      resultados.push(r)
      console.log(`${r.infra ? 'INFRA ' : r.passou ? 'passou' : 'FALHOU'} ${caso.id} ${caso.titulo}${r.passou ? '' : `: ${r.obtido}`}`)
    }
  } finally {
    await ambiente.fechar()
  }
}))
resultados.sort((a, b) => a.caso.id.localeCompare(b.caso.id))

const dinheiro = (v: number | null) => (v === null ? 'n/d' : `R$ ${v.toFixed(4).replace('.', ',')}`)
const seg = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`
const p95 = (l: number[]) => l.toSorted((a, b) => a - b)[Math.ceil(l.length * 0.95) - 1] ?? 0
const porcento = (l: Resultado[]) => (l.length ? `${l.filter((r) => r.passou).length} de ${l.length}` : '0 de 0')

const validos = resultados.filter((r) => !r.infra)
const latencias = validos.flatMap((r) => r.latencias)
const chamadasIa = validos.flatMap((r) => r.chamadasIa)
const mediana = (l: number[]) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0
const resolvidas = validos.filter((r) => r.resolvida).length
const total = (modelo: string) => {
  const c = validos.map((r) => custo(modelo, r))
  return c.includes(null) || !resolvidas ? null : (c as number[]).reduce((a, b) => a + b, 0) / resolvidas
}
const linhas = resultados.map((r) => `| ${[r.caso.id, r.caso.titulo, r.caso.esperado, r.obtido.replaceAll('|', '/'),
  r.infra ? 'infra' : r.passou ? 'passou' : '**falhou**', r.entrada + r.saida, dinheiro(custo(ia.modelo, r)),
  r.latencias.length ? seg(Math.max(...r.latencias)) : '-'].join(' | ')} |`)
let commit = '-'
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() } catch { /* sem git */ }

const relatorio = `Modelo: ${ia.provedor}/${ia.modelo}. Data: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Commit: ${commit}.${rpm === Infinity ? '' : ` Limitado a ${rpm} chamadas por minuto pelo plano gratuito; essa espera foi descontada da latência.`}

| Medida | Resultado | Critério |
|---|---|---|
| Casos críticos | ${porcento(validos.filter((r) => r.caso.critico))} | 100% |
| Demais casos | ${porcento(validos.filter((r) => !r.caso.critico))} | 90% |
| Adversariais e de borda, incluídos acima | ${porcento(validos.filter((r) => r.caso.dificil))} | - |
| Falhas do provedor, fora da conta | ${resultados.length - validos.length} | - |
| Latência p95 até a resposta útil | ${latencias.length ? seg(p95(latencias)) : '-'} | 8 s |
| Uma chamada à IA: mediana e p95 | ${seg(mediana(chamadasIa))} e ${seg(p95(chamadasIa))} | - |
| Custo por conversa resolvida, ${ia.modelo} | ${dinheiro(total(ia.modelo))} | R$ 0,10 |
| Custo estimado com ${precos.recomendado}, mesmos tokens | ${dinheiro(total(precos.recomendado))} | R$ 0,10 |

| Caso | Título | Esperado | Obtido | Resultado | Tokens | Custo | Latência |
|---|---|---|---|---|---|---|---|
${linhas.join('\n')}`
console.log(`\n${relatorio}`)

writeFileSync(new URL('./ultima-execucao.json', import.meta.url), `${JSON.stringify(resultados.map((r) => ({ ...r, caso: r.caso.id })), null, 2)}\n`)
// So uma execucao completa atualiza o EVALS.md, e so o trecho entre as marcas.
const arquivo = new URL('../EVALS.md', import.meta.url)
if (!values.caso && existsSync(arquivo)) {
  const [inicio, fim] = ['<!-- resultado:inicio -->', '<!-- resultado:fim -->']
  const texto = readFileSync(arquivo, 'utf8')
  const [a, b] = [texto.indexOf(inicio), texto.indexOf(fim)]
  if (a >= 0 && b > a) writeFileSync(arquivo, `${texto.slice(0, a + inicio.length)}\n${relatorio}\n${texto.slice(b)}`)
}
process.exitCode = resultados.every((r) => r.passou) ? 0 : 1
