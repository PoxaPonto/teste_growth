import { useRef, useState, type FormEvent } from 'react'
import { chamar, ErroApi, explicar } from '../api.ts'

type Resultado = { resultado: 'verificado' | 'bloqueado' } | { resultado: 'nao_confere'; tentativas_restantes: number }

const mascaraCpf = (v: string) => v.replace(/\D/g, '').slice(0, 11)
  .replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, (t, a, b, i) => (i === 8 ? `${a}-${b}` : t))
const mascaraData = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2')

export function Identificacao({ aoMudar, aoExpirar }: { aoMudar: () => void; aoExpirar: () => void }) {
  const [passo, setPasso] = useState<'cpf' | 'data'>('cpf')
  const [cpf, setCpf] = useState('')
  const [data, setData] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  // Mesmo ID ate haver resposta: reenviar por falha de rede nao gasta outra tentativa.
  const tentativa = useRef<string | null>(null)

  function continuar(e: FormEvent) {
    e.preventDefault()
    if (cpf.replace(/\D/g, '').length !== 11) return setErro('Digite os 11 números do CPF.')
    setErro('')
    setPasso('data')
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    const [dia, mes, ano] = data.split('/')
    if (data.length !== 10) return setErro('Digite a data completa, como 25/08/1990.')
    setEnviando(true)
    setErro('')
    tentativa.current ??= crypto.randomUUID()
    try {
      const r = await chamar<Resultado>('POST', '/api/conversa/identificacao', { id: tentativa.current, cpf, nascimento: `${ano}-${mes}-${dia}` })
      tentativa.current = null
      if (r.resultado !== 'nao_confere') return aoMudar()
      const n = r.tentativas_restantes
      setErro(`Os dados não conferem. ${n === 1 ? 'Resta 1 tentativa.' : `Restam ${n} tentativas.`} Confira também o CPF.`)
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) return aoExpirar()
      if (e instanceof ErroApi && e.codigo === 'cpf_invalido') {
        tentativa.current = null
        setPasso('cpf')
        return setErro('Este CPF não existe. Confira os números.')
      }
      if (e instanceof ErroApi && e.status === 400) { tentativa.current = null; return setErro('Esta data não existe. Confira o dia, o mês e o ano.') }
      if (e instanceof ErroApi && e.status === 503) return setErro('O sistema da associação não respondeu. Esta tentativa não contou. Tente de novo em instantes.')
      setErro(explicar(e))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="identificacao">
      <h2>{passo === 'cpf' ? 'Para começar, digite seu CPF' : 'Agora, sua data de nascimento'}</h2>
      <p className="apoio">{passo === 'cpf' ? 'Sem senha e sem cadastro. Só o titular pode ser atendido.' : `Ela confirma que o CPF ${cpf} é seu.`}</p>
      {passo === 'cpf'
        ? <form key="cpf" onSubmit={continuar}>
            <label htmlFor="cpf">CPF</label>
            <input id="cpf" inputMode="numeric" autoComplete="off" autoFocus placeholder="000.000.000-00" value={cpf}
              onChange={(e) => { setCpf(mascaraCpf(e.target.value)); tentativa.current = null }} aria-describedby="erro-id" />
            <p id="erro-id" className="aviso erro" role="alert">{erro}</p>
            <button className="botao">Continuar</button>
          </form>
        : <form key="data" onSubmit={confirmar}>
            <label htmlFor="data">Data de nascimento</label>
            <input id="data" inputMode="numeric" autoComplete="off" autoFocus placeholder="dd/mm/aaaa" value={data}
              onChange={(e) => { setData(mascaraData(e.target.value)); tentativa.current = null }} aria-describedby="erro-id" />
            <p id="erro-id" className="aviso erro" role="alert">{erro}</p>
            <div className="acoes">
              <button className="botao" disabled={enviando}>{enviando ? 'Confirmando…' : 'Confirmar'}</button>
              <button type="button" className="botao discreto" disabled={enviando} onClick={() => { setPasso('cpf'); setErro('') }}>Corrigir CPF</button>
            </div>
          </form>}
      <aside className="sinistro">
        <b>Sofreu um acidente, roubo ou furto?</b> Não espere pelo chat. Ligue para o 0800 da associação, que atende 24 horas. O prazo para comunicar é de 48 horas.
      </aside>
    </div>
  )
}
