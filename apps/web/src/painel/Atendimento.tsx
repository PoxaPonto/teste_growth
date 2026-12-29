import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { chamar, ErroApi, explicar } from '../api.ts'
import { cpfBr, dataBr, mesBr, parcelasBr, reais } from '../comum/formato.ts'
import { Mensagens } from '../comum/Mensagens.tsx'
import { Placa } from '../comum/Placa.tsx'
import type { Mensagem, Modo } from '../comum/tipos.ts'
import { usarConsulta } from '../comum/usarConsulta.ts'
import { usarAviso } from './aviso.ts'

const API = '/api/atendente/conversas'
interface Item { id: string; modo: Modo; motivo: string; na_fila_desde: string; nome: string | null; verificada: boolean; ultima_mensagem: string | null; sem_resposta: number; ultima_do_associado: number }
interface Acordo { id: string; estado: string; total: number; entrada: number; parcelas: number[]; erp_acordo_id: number | null }
interface Aberta {
  id: string; modo: Modo; motivo: string; na_fila_desde: string; nome: string | null; verificada: boolean
  cpf_nao_verificado: string | null; veiculos: { placa: string; modelo: string }[]; acordos: Acordo[]; mensagens: Mensagem[]
}
interface Divida {
  itens: { boletoId: number; placa: string; competencia: string; vencimento: string; diasAtraso: number; total: number }[]
  totalVencido: number; totalAVencer: number; calculadoEm: string
}

const MOTIVOS: Record<string, [string, string]> = {
  sinistro: ['Acidente, roubo ou furto', 'Já foi orientado a ligar para o 0800 em até 48 horas.'],
  verificacao_bloqueada: ['Identidade não confirmada', 'Errou os dados 3 vezes. Pode não ser o titular: confirme a identidade antes de informar qualquer dado.'],
  acordo_incerto: ['Acordo sem confirmação', 'O ERP não respondeu ao registro. Confira no ERP se o acordo existe antes de fazer outro.'],
  atraso_acima_do_limite: ['Mais de 90 dias de atraso', 'Quer negociar, e o acordo precisa de análise.'],
  demora: ['Consulta demorou demais', 'O pedido não foi concluído pelo assistente.'],
  falha_tecnica: ['Falha do assistente', 'O pedido não foi concluído pelo assistente.'],
  conversa_longa: ['Conversa longa', 'Muitas mensagens sem resolver.'],
  pedido_do_associado: ['Pediu um atendente', ''],
  desconto_ou_excecao: ['Pediu desconto ou exceção', 'O assistente não informou nenhuma condição especial.'],
  contestacao_de_valor: ['Discorda do valor', 'Confira os valores com ele.'],
  reclamacao: ['Reclamação', 'Está insatisfeito com o atendimento.'],
  comprovante: ['Comprovante para conferir', 'O pagamento ainda não aparece no ERP. A baixa é feita pelo financeiro.'],
  terceiro: ['Não é o titular', 'Quem escreve disse não ser o titular. Não informe dados dele.'],
  outro_assunto: ['Outro assunto', 'O pedido não é de cobrança.'],
}
const motivo = (m: string) => MOTIVOS[m] ?? [m, '']
const espera = (desde: string) => {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(desde)) / 60_000))
  return min < 1 ? 'agora' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}

export function Atendimento({ sair }: { sair: () => void }) {
  const [aberta, setAberta] = useState<string | null>(null)
  const lista = usarConsulta<Item[]>(() => chamar('GET', API), () => 3000, 'lista')
  useEffect(() => { if (lista.erro instanceof ErroApi && lista.erro.status === 401) sair() }, [lista.erro])
  const fila = lista.dado?.filter((i) => i.modo === 'fila') ?? []
  const meus = lista.dado?.filter((i) => i.modo === 'humano') ?? []
  const aviso = usarAviso(lista.dado, aberta)
  const grupo = (titulo: string, itens: Item[], vazio: string) => (
    <section>
      <h2>{titulo} <span>{itens.length}</span></h2>
      {!itens.length && <p className="ajuda">{vazio}</p>}
      <ul>{itens.map((i) => (
        <li key={i.id}>
          <button className={`item ${i.motivo} ${i.sem_resposta ? 'nova' : ''}`} aria-current={aberta === i.id} onClick={() => setAberta(i.id)}>
            <b>{i.nome ?? 'Não verificado'}</b><time>{espera(i.na_fila_desde)}</time>
            <span>{motivo(i.motivo)[0]}</span>
            {i.sem_resposta > 0 && <em>{i.sem_resposta === 1 ? '1 mensagem sem resposta' : `${i.sem_resposta} mensagens sem resposta`}</em>}
            {i.ultima_mensagem && <small>{i.ultima_mensagem}</small>}
          </button>
        </li>
      ))}</ul>
    </section>
  )
  return (
    <main className={`painel ${aberta ? 'com-conversa' : ''}`}>
      <nav className="fila" aria-label="Conversas">
        <header className="barra"><h1>Atendimento</h1><button className="botao discreto" onClick={sair}>Sair</button></header>
        <button type="button" className="som" aria-pressed={aviso.ligado} onClick={aviso.alternar}>{aviso.ligado ? 'Som ligado' : 'Som desligado'}</button>
        {lista.erro !== null && <p className="faixa-erro" role="alert">Sem conexão. Tentando de novo…</p>}
        {lista.dado && <>
          {grupo('Na fila', fila, 'Ninguém esperando.')}
          {grupo('Em atendimento', meus, 'Assuma uma conversa da fila para começar.')}
        </>}
      </nav>
      {aberta
        ? <Conversa key={aberta} id={aberta} voltar={() => setAberta(null)} mudou={lista.atualizar} />
        : <p className="vazio">Escolha uma conversa para ver o motivo, os dados e o histórico.</p>}
    </main>
  )
}

function Conversa({ id, voltar, mudou }: { id: string; voltar: () => void; mudou: () => void }) {
  const url = `${API}/${id}`
  const { dado: c, erro, atualizar } = usarConsulta<Aberta>(() => chamar('GET', url), (d) => (d?.modo === 'encerrada' ? null : 2000), id)
  const [falha, setFalha] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function agir(caminho: string, corpo: object = {}) {
    setOcupado(true)
    setFalha('')
    try {
      await chamar('POST', url + caminho, corpo)
      return true
    } catch (e) {
      setFalha(explicar(e))
      return false
    } finally {
      setOcupado(false)
      atualizar()
      mudou()
    }
  }
  if (!c) return <p className="vazio">{erro ? explicar(erro) : 'Abrindo a conversa…'}</p>
  const [titulo, detalhe] = motivo(c.motivo)
  return (
    <>
      <section className="conversa" aria-label="Conversa aberta">
        <header className="barra">
          <button className="botao discreto voltar" onClick={voltar}>Voltar</button>
          <div><h2>{c.nome ?? 'Não verificado'}</h2><p>{titulo}</p></div>
          {c.modo === 'humano' && <button className="botao discreto" disabled={ocupado}
            onClick={() => { if (confirm('Encerrar o atendimento?')) void agir('/encerrar') }}>Encerrar</button>}
        </header>
        <Mensagens mensagens={c.mensagens} proprio="atendente" rotulo="Histórico" cartao={(m) => {
          const a = m.anexo!
          if (a.tipo === 'comprovante') {
            const src = `${url}/comprovantes/${a.comprovante_id}`
            return <a href={src} target="_blank" rel="noreferrer"><img className="comprovante" src={src} alt="Comprovante enviado pelo associado. Abrir em tamanho real" /></a>
          }
          return a.tipo === 'boleto'
            ? <p className="nota">Boleto enviado: {a.placa}, {mesBr(a.competencia)}, {reais(a.valor)}, vence em {dataBr(a.vencimento)}</p>
            : <p className="nota">Proposta mostrada: entrada de {reais(a.entrada)} e mais {parcelasBr(a.parcelas)}</p>
        }} />
        {(falha || erro !== null) && <p className="faixa-erro" role="alert">{falha || 'Sem conexão. Tentando de novo…'}</p>}
        {c.modo === 'fila' && <footer className="fim"><p>O associado está esperando.</p><button className="botao" disabled={ocupado} onClick={() => agir('/assumir')}>Assumir conversa</button></footer>}
        {c.modo === 'humano' && <Responder enviar={(id, texto) => agir('/mensagens', { id, texto })} />}
        {c.modo === 'encerrada' && <footer className="fim"><p>Atendimento encerrado.</p></footer>}
      </section>

      <aside className="contexto" aria-label="Dados do atendimento">
        <h2>{titulo}</h2>
        {detalhe && <p>{detalhe}</p>}
        <p className={c.verificada ? 'selo ok' : 'selo alerta'}>{c.verificada ? 'Confirmou CPF e nascimento' : 'Identidade não confirmada'}</p>
        {c.cpf_nao_verificado && <p>CPF digitado: <b>{cpfBr(c.cpf_nao_verificado)}</b></p>}
        {c.veiculos.length > 0 && <><h3>Veículos</h3><ul className="veiculos">{c.veiculos.map((v) => <li key={v.placa}><Placa placa={v.placa} /> {v.modelo}</li>)}</ul></>}
        {c.verificada && <DividaAtual url={url} />}
        {c.acordos.length > 0 && <><h3>Acordos por este sistema</h3>{c.acordos.map((a) => <AcordoItem key={a.id} acordo={a} podeResolver={c.modo === 'humano'} resolver={(n) => agir(`/acordos/${a.id}/resolver`, { erp_acordo_id: n })} />)}</>}
      </aside>
    </>
  )
}

function DividaAtual({ url }: { url: string }) {
  const { dado: d, erro } = usarConsulta<Divida>(() => chamar('GET', `${url}/divida`), () => null, url)
  return (
    <>
      <h3>Dívida atualizada</h3>
      {!d && <p className="ajuda">{erro ? 'O ERP não respondeu. Tentando de novo…' : 'Consultando o ERP…'}</p>}
      {d && (d.itens.length === 0 ? <p>Nenhum boleto em aberto.</p> : <>
        <dl className="contas">{d.itens.map((i) => (
          <div key={i.boletoId}><dt>{mesBr(i.competencia)}, {i.placa}<small>{i.diasAtraso ? `vencido há ${i.diasAtraso} dias` : `vence em ${dataBr(i.vencimento)}`}</small></dt><dd>{reais(i.total)}</dd></div>
        ))}<div className="total"><dt>Total vencido</dt><dd>{reais(d.totalVencido)}</dd></div></dl>
        <p className="ajuda">Consultado às {new Date(d.calculadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</p>
      </>)}
    </>
  )
}

const ESTADO_ACORDO: Record<string, string> = {
  proposta: 'Proposta, sem confirmação', enviando: 'Sendo registrado', criado: 'Registrado', incerto: 'Sem confirmação do ERP', recusado: 'Não registrado', encerrado: 'Encerrado',
}
function AcordoItem({ acordo: a, podeResolver, resolver }: { acordo: Acordo; podeResolver: boolean; resolver: (n: number | null) => void }) {
  const [numero, setNumero] = useState('')
  return (
    <div className="acordo">
      <p><b>{ESTADO_ACORDO[a.estado] ?? a.estado}{a.erp_acordo_id ? `, nº ${a.erp_acordo_id}` : ''}</b><br />Entrada de {reais(a.entrada)} e mais {parcelasBr(a.parcelas)}</p>
      {a.estado === 'incerto' && (podeResolver
        ? <form onSubmit={(e) => { e.preventDefault(); resolver(Number(numero)) }}>
            <label htmlFor={`n${a.id}`}>Número do acordo no ERP</label>
            <input id={`n${a.id}`} inputMode="numeric" required pattern="[1-9][0-9]{0,8}" value={numero} onChange={(e) => setNumero(e.target.value)} />
            <div className="acoes">
              <button className="botao">Existe no ERP</button>
              <button type="button" className="botao discreto" onClick={() => { if (confirm('Você conferiu que este acordo não existe no ERP?')) resolver(null) }}>Não existe</button>
            </div>
          </form>
        : <p className="ajuda">Assuma a conversa para informar o resultado.</p>)}
    </div>
  )
}

function Responder({ enviar }: { enviar: (id: string, texto: string) => Promise<boolean> }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  // O ID so muda quando o texto muda ou a mensagem sai, para o reenvio nao duplicar.
  const id = useRef<string | null>(null)
  async function mandar(e?: FormEvent) {
    e?.preventDefault()
    if (!texto.trim() || enviando) return
    id.current ??= crypto.randomUUID()
    setEnviando(true)
    if (await enviar(id.current, texto.trim())) { setTexto(''); id.current = null }
    setEnviando(false)
  }
  return (
    <form className="escrever" onSubmit={mandar}>
      <textarea rows={2} maxLength={2000} value={texto} placeholder="Escreva sua resposta" aria-label="Resposta"
        onChange={(e) => { setTexto(e.target.value); id.current = null }}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void mandar() } }} />
      <button className="botao" disabled={!texto.trim() || enviando}>{enviando ? 'Enviando…' : 'Enviar'}</button>
    </form>
  )
}
