import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { chamar, enviarImagem, ErroApi, explicar } from '../api.ts'
import { Mensagens } from '../comum/Mensagens.tsx'
import type { Mensagem, Modo } from '../comum/tipos.ts'
import { usarConsulta } from '../comum/usarConsulta.ts'
import { CartaoBoleto, CartaoProposta } from './Cartoes.tsx'
import { Colinha } from './Colinha.tsx'

interface Conversa { modo: Modo; nome: string | null; digitando: boolean; posicao: number | null; falta: 'cpf' | 'nascimento' | null; mensagens: Mensagem[] }
/** Mensagem ainda nao confirmada pelo servidor. O ID se repete em cada reenvio. */
interface Envio { id: string; texto: string; imagem?: File; erro: string }

const abrir = () => chamar('POST', '/api/conversa', {})
const SITUACAO: Record<Modo, (c: Conversa) => string> = {
  identificacao: () => 'Confirmando quem é você',
  bot: () => 'Assistente virtual',
  fila: (c) => `Aguardando um atendente. ${c.posicao === 1 ? 'Você é o próximo.' : `Você é o ${c.posicao}º da fila.`}`,
  humano: () => 'Você está falando com um atendente',
  encerrada: () => 'Conversa encerrada',
}

export function Chat() {
  const [expirou, setExpirou] = useState(false)
  const [sessao, setSessao] = useState(0)
  const [envios, setEnvios] = useState<Envio[]>([])
  const [texto, setTexto] = useState('')
  const iniciada = useRef(false)

  const { dado: c, erro, atualizar } = usarConsulta<Conversa>(async () => {
    if (!iniciada.current) { await abrir(); iniciada.current = true }
    try {
      return await chamar<Conversa>('GET', '/api/conversa')
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) setExpirou(true)
      throw e
    }
  }, (d) => (!d ? 1000 : d.modo === 'encerrada' ? 15_000 : d.digitando ? 1000 : 2000), `s${sessao}`)

  function recomecar() {
    iniciada.current = false
    setExpirou(false)
    setEnvios([])
    setTexto('')
    setSessao((n) => n + 1)
  }

  async function enviar(envio: Envio) {
    setEnvios((l) => [...l.filter((x) => x.id !== envio.id), { ...envio, erro: '' }])
    for (let tentativa = 1; ; tentativa++) {
      try {
        if (envio.imagem) await enviarImagem(`/api/conversa/comprovantes?id=${envio.id}`, envio.imagem)
        else await chamar('POST', '/api/conversa/mensagens', { id: envio.id, texto: envio.texto })
        break
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) return setExpirou(true)
        // Rede ruim ou servidor fora: tenta sozinho mais duas vezes, com o mesmo ID.
        const passageiro = e instanceof ErroApi && (e.status === 0 || e.status >= 500)
        if (!passageiro || tentativa === 3) {
          setEnvios((l) => l.map((x) => (x.id === envio.id ? { ...x, erro: explicar(e) } : x)))
          return
        }
        await new Promise((ok) => setTimeout(ok, tentativa * 1000))
      }
    }
    setEnvios((l) => l.filter((x) => x.id !== envio.id))
    atualizar()
  }

  function preencher(t: string) {
    setTexto(t)
    document.getElementById('mensagem')?.focus()
  }

  async function encerrar() {
    if (!confirm('Encerrar esta conversa?')) return
    await chamar('POST', '/api/conversa/encerrar', {}).catch(() => {})
    atualizar()
  }

  if (expirou) {
    return (
      <main className="pagina estreita">
        <h1>Sua sessão terminou</h1>
        <p className="apoio">Para proteger seus dados, a conversa fecha depois de 30 minutos sem mensagens. Identifique-se de novo para continuar.</p>
        <button className="botao" onClick={recomecar}>Começar de novo</button>
      </main>
    )
  }

  const semRede = erro !== null
  const emConversa = c && c.modo !== 'identificacao'
  return (
    <div className="com-colinha">
    <main className="chat">
      <header className="barra">
        <div>
          <h1>Autoatendimento</h1>
          <p role="status">{c ? SITUACAO[c.modo](c) : 'Conectando…'}</p>
        </div>
        {emConversa && c.modo !== 'encerrada' && <button className="botao discreto" onClick={encerrar}>Encerrar</button>}
      </header>
      {semRede && <p className="faixa-erro" role="alert">Sem conexão. Tentando reconectar…</p>}

      {c && <>
        <Mensagens mensagens={c.mensagens} proprio="associado" rotulo="Conversa" cartao={(m) => {
          const a = m.anexo!
          if (a.tipo === 'boleto') return <CartaoBoleto boleto={a} />
          if (a.tipo === 'proposta') return <CartaoProposta proposta={a} estado={m.estado_acordo} ativo={c.modo !== 'encerrada'} atualizar={atualizar} />
          return <img className="comprovante" src={`/api/conversa/comprovantes/${a.comprovante_id}`} alt="Comprovante enviado" />
        }}>
          {envios.map((e) => (
            <article key={e.id} className="fala minha associado">
              <p className={`balao ${e.erro ? 'falhou' : 'enviando'}`}>{e.imagem ? `Imagem: ${e.imagem.name}` : e.texto}</p>
              {e.erro
                ? <div className="reenvio" role="alert">
                    <span>Não enviada. {e.erro}</span>
                    <button onClick={() => enviar(e)}>Enviar de novo</button>
                    <button onClick={() => setEnvios((l) => l.filter((x) => x.id !== e.id))}>Descartar</button>
                  </div>
                : <time>Enviando…</time>}
            </article>
          ))}
          {c.digitando && <p className="digitando" role="status"><i /><i /><i /><span>Assistente digitando</span></p>}
        </Mensagens>
        {c.modo === 'encerrada'
          ? <footer className="fim"><p>Esta conversa terminou.</p><button className="botao" onClick={recomecar}>Iniciar nova conversa</button></footer>
          : <Escrever texto={texto} setTexto={setTexto} enviar={enviar} podeAnexar={c.modo !== 'identificacao'}
              dica={c.falta === 'cpf' ? 'Digite seu CPF' : c.falta === 'nascimento' ? 'Data de nascimento' : 'Mensagem'} />}
      </>}
    </main>
    <Colinha preencher={preencher} aoRecomecar={recomecar} />
    </div>
  )
}

const TIPOS = ['image/png', 'image/jpeg', 'image/webp']

interface PropsEscrever { texto: string; setTexto: (t: string) => void; enviar: (e: Envio) => void; podeAnexar: boolean; dica: string }
function Escrever({ texto, setTexto, enviar, podeAnexar, dica }: PropsEscrever) {
  const [erro, setErro] = useState('')
  const campo = useRef<HTMLTextAreaElement>(null)
  const arquivo = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = campo.current!
    t.style.height = 'auto'
    t.style.height = `${Math.min(t.scrollHeight + 2, 140)}px`
  }, [texto])

  function mandar(e?: FormEvent) {
    e?.preventDefault()
    if (!texto.trim()) return
    enviar({ id: crypto.randomUUID(), texto: texto.trim(), erro: '' })
    setTexto('')
    campo.current?.focus()
  }
  function anexar(f: File | undefined) {
    if (arquivo.current) arquivo.current.value = ''
    if (!f) return
    if (!TIPOS.includes(f.type)) return setErro('Envie uma imagem PNG, JPG ou WebP.')
    if (f.size > 5 * 1024 * 1024) return setErro('A imagem passa de 5 MB. Envie uma menor.')
    setErro('')
    enviar({ id: crypto.randomUUID(), texto: '', imagem: f, erro: '' })
  }
  const tecla = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); mandar() }
  }
  return (
    <form className="escrever" onSubmit={mandar}>
      {erro && <p className="aviso erro" role="alert">{erro}</p>}
      {podeAnexar && <>
        <input ref={arquivo} id="arquivo" className="oculto" type="file" accept={TIPOS.join(',')} tabIndex={-1} aria-label="Escolher comprovante" onChange={(e) => anexar(e.target.files?.[0])} />
        <button type="button" className="botao discreto icone" title="Enviar comprovante" aria-label="Enviar comprovante" onClick={() => arquivo.current?.click()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5 12 19.4a5 5 0 0 1-7-7l8.3-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.1a1.7 1.7 0 0 1-2.4-2.3l7.5-7.5" /></svg>
        </button>
      </>}
      <textarea ref={campo} id="mensagem" rows={1} maxLength={1000} value={texto} placeholder={dica} aria-label="Mensagem"
        onChange={(e) => setTexto(e.target.value)} onKeyDown={tecla} />
      <button className="botao" disabled={!texto.trim()}>Enviar</button>
    </form>
  )
}
