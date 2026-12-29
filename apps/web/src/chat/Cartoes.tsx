import { useState } from 'react'
import { chamar, explicar } from '../api.ts'
import { dataBr, mesBr, parcelasBr, reais } from '../comum/formato.ts'
import { Placa } from '../comum/Placa.tsx'
import type { Anexo } from '../comum/tipos.ts'

type De<T extends Anexo['tipo']> = Extract<Anexo, { tipo: T }>

export function CartaoBoleto({ boleto: b }: { boleto: De<'boleto'> }) {
  const [copiado, setCopiado] = useState<'sim' | 'falhou' | ''>('')
  const url = `/api/conversa/documentos/${b.documento_id}`
  async function copiar() {
    try {
      await navigator.clipboard.writeText(b.linha_digitavel.replace(/\D/g, ''))
      setCopiado('sim')
    } catch { setCopiado('falhou') }
  }
  return (
    <section className="cartao" aria-label={`Boleto do veículo ${b.placa}`}>
      <header><Placa placa={b.placa} /><span>Mensalidade {mesBr(b.competencia)}</span></header>
      <p className="valor">{reais(b.valor)}</p>
      <p>Vence em {dataBr(b.vencimento)}</p>
      {b.sem_encargos && <p className="ajuda">Valor original, sem a multa e os juros do atraso.</p>}
      <p className="linha">{b.linha_digitavel}</p>
      <div className="acoes">
        <a className="botao" href={url} target="_blank" rel="noreferrer">Abrir PDF</a>
        <a className="botao discreto" href={url} download="boleto-ficticio.pdf">Baixar</a>
        <button type="button" className="botao discreto" onClick={copiar}>{copiado === 'sim' ? 'Código copiado' : 'Copiar código'}</button>
      </div>
      {copiado === 'falhou' && <p className="aviso erro" role="alert">O navegador não deixou copiar. Selecione o código acima.</p>}
      <p className="ajuda">Documento fictício, sem valor para pagamento.</p>
    </section>
  )
}

const ESTADOS: Record<string, string> = {
  criado: 'Acordo registrado.',
  enviando: 'Registrando o acordo. Não feche esta tela.',
  incerto: 'Sem confirmação do registro. Um atendente vai conferir.',
  recusado: 'O sistema não aceitou este acordo.',
  expirado: 'Esta proposta não vale mais.',
  encerrado: 'Acordo encerrado.',
}

export function CartaoProposta({ proposta: p, estado, ativo, atualizar }: {
  proposta: De<'proposta'>; estado: string | null; ativo: boolean; atualizar: () => void
}) {
  const [enviando, setEnviando] = useState('')
  const [erro, setErro] = useState('')
  async function decidir(acao: 'confirmar' | 'recusar') {
    setEnviando(acao)
    setErro('')
    try {
      const r = await chamar<{ resultado?: string }>('POST', `/api/conversa/acordos/${p.acordo_id}/${acao}`, {})
      if (r.resultado === 'acordo_em_andamento') setErro('Você já tem um acordo em andamento.')
    } catch (e) {
      setErro(explicar(e))
    } finally {
      setEnviando('')
      atualizar()
    }
  }
  return (
    <section className="cartao" aria-label="Proposta de acordo">
      <header><b>Proposta de acordo</b></header>
      <dl className="contas">
        <div><dt>Dívida atualizada</dt><dd>{reais(p.total)}</dd></div>
        <div><dt>Entrada</dt><dd>{reais(p.entrada)}</dd></div>
        <div><dt>Parcelas</dt><dd>{parcelasBr(p.parcelas)}</dd></div>
      </dl>
      {estado === 'proposta' && ativo
        ? <div className="acoes">
            <button type="button" className="botao" disabled={!!enviando} onClick={() => decidir('confirmar')}>
              {enviando === 'confirmar' ? 'Registrando…' : 'Confirmar acordo'}
            </button>
            <button type="button" className="botao discreto" disabled={!!enviando} onClick={() => decidir('recusar')}>Agora não</button>
          </div>
        : <p className={`situacao ${estado}`}>{ESTADOS[estado ?? 'expirado'] ?? ESTADOS.expirado}</p>}
      {erro && <p className="aviso erro" role="alert">{erro}</p>}
    </section>
  )
}
