import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { chamar, explicar } from '../api.ts'

type Papel = 'atendente' | 'admin'
interface Props { papel: Papel; titulo: string; children: (sair: () => void) => ReactNode }

/** Mostra o conteudo so depois do login. Quem protege os dados e o backend; aqui e so a tela. */
export function Entrar({ papel, titulo, children }: Props) {
  const [atual, setAtual] = useState<Papel | null | undefined>(undefined)
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    chamar<{ papel: Papel | null }>('GET', '/api/painel/sessao')
      .then((r) => setAtual(r.papel))
      .catch((e) => { setAtual(null); setErro(explicar(e)) })
  }, [])

  async function entrar(evento: FormEvent) {
    evento.preventDefault()
    setEnviando(true)
    setErro('')
    try {
      const r = await chamar<{ papel: Papel }>('POST', '/api/painel/entrar', { papel, senha })
      setSenha('')
      setAtual(r.papel)
    } catch (e) {
      setErro(explicar(e))
    } finally {
      setEnviando(false)
    }
  }
  async function sair() {
    await chamar('POST', '/api/painel/sair', {}).catch(() => {})
    setAtual(null)
  }

  if (atual === undefined) return <main className="pagina" aria-busy="true"><p className="apoio">Carregando…</p></main>
  if (atual === papel) return children(sair)
  const quem = papel === 'admin' ? 'administrador' : 'atendente'
  return (
    <main className="pagina estreita">
      <h1>{titulo}</h1>
      <form onSubmit={entrar}>
        <label htmlFor="senha">Senha de {quem}</label>
        <input id="senha" type="password" autoComplete="current-password" autoFocus required
          value={senha} onChange={(e) => setSenha(e.target.value)} aria-describedby="erro-senha" />
        <p id="erro-senha" className="aviso erro" role="alert">{erro}</p>
        <button className="botao" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  )
}
