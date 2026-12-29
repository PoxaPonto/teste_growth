import { useEffect, useRef, type ReactNode } from 'react'
import { hora } from './formato.ts'
import type { Mensagem } from './tipos.ts'

interface Props {
  mensagens: Mensagem[]
  /** De quem sao as mensagens a direita. */
  proprio: 'associado' | 'atendente'
  cartao: (m: Mensagem) => ReactNode
  children?: ReactNode
  rotulo: string
}
const NOMES = { associado: 'Associado', bot: 'Assistente', atendente: 'Atendente', sistema: '' }

export function Mensagens({ mensagens, proprio, cartao, children, rotulo }: Props) {
  const caixa = useRef<HTMLDivElement>(null)
  const noFim = useRef(true)
  const ultimoTopo = useRef(0)
  // Acompanha o fim, mas nao arrasta quem subiu para ler.
  const descer = () => {
    const c = caixa.current
    if (c && noFim.current) c.scrollTop = c.scrollHeight
  }
  useEffect(descer)
  useEffect(() => {
    const observador = new ResizeObserver(descer)
    observador.observe(caixa.current!)
    return () => observador.disconnect()
  }, [])
  return (
    <div className="mensagens" ref={caixa} role="log" aria-label={rotulo} tabIndex={0}
      onLoad={descer}
      onScroll={(e) => {
        const c = e.currentTarget
        const perto = c.scrollHeight - c.scrollTop - c.clientHeight < 80
        // Imagem carregando ou janela menor tambem afastam do fim; so conta quando a pessoa sobe.
        if (perto) noFim.current = true
        else if (c.scrollTop < ultimoTopo.current) noFim.current = false
        ultimoTopo.current = c.scrollTop
      }}>
      {mensagens.map((m, i) => {
        if (m.autor === 'sistema') return <p key={m.id} className="aviso-conversa">{m.texto}</p>
        const minha = m.autor === proprio
        const mudou = mensagens[i - 1]?.autor !== m.autor
        const texto = m.anexo?.tipo === 'comprovante' ? '' : m.texto
        return (
          <article key={m.id} className={`fala ${minha ? 'minha' : ''} ${m.autor}`}>
            {!minha && mudou && <h3>{NOMES[m.autor]}</h3>}
            {texto && <p className="balao">{texto}</p>}
            {m.anexo && cartao(m)}
            <time dateTime={m.criada_em}>{hora(m.criada_em)}</time>
          </article>
        )
      })}
      {children}
    </div>
  )
}
