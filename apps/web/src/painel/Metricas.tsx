import { useEffect, useState } from 'react'
import { ErroApi, chamar, explicar } from '../api.ts'
import { usarConsulta } from '../comum/usarConsulta.ts'
import { MOTIVOS } from './motivos.ts'

interface Dados {
  limites: { p95_ms: number; custo_por_resolvida: number }
  conversas: { iniciadas: number; verificadas: number; humano: number; resolvidas: number; na_fila: number }
  motivos: { motivo: string; total: number }[]
  tempo: { respostas: number; p50_ms: number | null; p95_ms: number | null }
  custo: { total: number | null; por_resolvida: number | null }
  modelos: { modelo: string; tokens: number; custo: number | null }[]
  respostas_bloqueadas: number
}
const PERIODOS = [[1, '24 horas'], [7, '7 dias'], [30, '30 dias']] as const
const numero = (n: number) => n.toLocaleString('pt-BR')
const segundos = (ms: number | null) => (ms === null ? 'Sem dados' : `${(ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`)
const dinheiro = (v: number | null, vazio = 'Sem dados') => (v === null ? vazio : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 4 }))

export function Metricas({ sair }: { sair: () => void }) {
  const [dias, setDias] = useState(7)
  const { dado: d, erro } = usarConsulta<Dados>(() => chamar('GET', `/api/admin/metricas?dias=${dias}`), () => 15_000, String(dias))
  useEffect(() => { if (erro instanceof ErroApi && erro.status === 401) sair() }, [erro])
  const limite = (valor: number | null, maximo: number, texto: string) => valor === null ? null
    : <small className={valor > maximo ? 'fora' : 'dentro'}>{valor > maximo ? 'Acima' : 'Dentro'} do limite de {texto}</small>
  const maior = Math.max(1, ...(d?.motivos.map((m) => m.total) ?? []))
  return (
    <main className="pagina larga">
      <header className="topo">
        <h1>Métricas do atendimento</h1>
        <div className="acoes"><a href="/admin">Configuração da IA</a><button type="button" className="botao discreto" onClick={sair}>Sair</button></div>
      </header>
      <div className="periodo" role="group" aria-label="Período">
        {PERIODOS.map(([n, nome]) => <button key={n} type="button" aria-pressed={dias === n} onClick={() => setDias(n)}>{nome}</button>)}
      </div>
      {erro !== null && <p className="aviso erro" role="alert">{explicar(erro)}</p>}
      {!d ? erro === null && <p className="apoio">Carregando…</p> : <>
        <dl className="numeros">
          <div><dt>Resolvidas pelo bot</dt><dd>{numero(d.conversas.resolvidas)}</dd><small>de {numero(d.conversas.iniciadas)} conversas iniciadas</small></div>
          <div><dt>Passadas para atendente</dt><dd>{numero(d.conversas.humano)}</dd><small>{numero(d.conversas.na_fila)} esperando agora</small></div>
          <div><dt>95% das respostas em até</dt><dd>{segundos(d.tempo.p95_ms)}</dd>{limite(d.tempo.p95_ms, d.limites.p95_ms, '8 s')}<small>{d.tempo.respostas ? `metade em até ${segundos(d.tempo.p50_ms)}, em ${numero(d.tempo.respostas)} respostas` : 'O bot ainda não respondeu neste período'}</small></div>
          <div><dt>Custo por conversa resolvida</dt><dd>{dinheiro(d.custo.por_resolvida)}</dd>{limite(d.custo.por_resolvida, d.limites.custo_por_resolvida, 'R$ 0,10')}<small>{dinheiro(d.custo.total, 'modelo sem preço cadastrado')} no total</small></div>
        </dl>
        <section>
          <h2>Por que passou para atendente</h2>
          {d.motivos.length === 0 ? <p className="ajuda">Nenhuma conversa passada neste período.</p>
            : <table className="barras"><tbody>{d.motivos.map((m) => (
              <tr key={m.motivo}><th scope="row">{MOTIVOS[m.motivo]?.[0] ?? m.motivo}</th>
                <td><i style={{ width: `${(m.total / maior) * 100}%` }} /></td><td>{numero(m.total)}</td></tr>
            ))}</tbody></table>}
        </section>
        <section>
          <h2>Uso da IA</h2>
          {d.modelos.length === 0 ? <p className="ajuda">A IA ainda não respondeu neste período.</p>
            : <dl className="contas">{d.modelos.map((m) => (
              <div key={m.modelo}><dt>{m.modelo}<small>{numero(m.tokens)} tokens</small></dt><dd>{dinheiro(m.custo, 'sem preço')}</dd></div>
            ))}<div><dt>Respostas bloqueadas<small>A IA citou algo que o sistema não informou</small></dt><dd>{numero(d.respostas_bloqueadas)}</dd></div></dl>}
          <p className="ajuda">Custo a preço público. No plano gratuito, nada é cobrado.</p>
        </section>
        <p className="ajuda">Resolvida: o bot respondeu, ninguém precisou assumir e a conversa terminou ou está parada há 30 minutos.</p>
      </>}
    </main>
  )
}
