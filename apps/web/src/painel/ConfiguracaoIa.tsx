import { useEffect, useState, type FormEvent } from 'react'
import { chamar, ErroApi, explicar } from '../api.ts'

interface Estado {
  atual: { provedor: string; modelo: string; url_base: string | null; chave_final: string; atualizada_em: string } | null
  provedores: { id: string; nome: string; sugestao: string; pede_url: boolean }[]
}
type Teste =
  | { ok: true; latencia_ms: number; tokens: { entrada: number; saida: number } }
  | { ok: false; motivo: string }
type Aviso = { tipo: 'ok' | 'erro' | 'neutro'; texto: string } | null

const FALHAS: Record<string, string> = {
  chave_recusada: 'O provedor recusou a chave. Confira se ela foi copiada inteira e se é deste provedor.',
  modelo_nao_encontrado: 'O provedor não encontrou este modelo. Escolha um da lista ou confira o nome.',
  limite_atingido: 'A chave funciona, mas o limite de uso foi atingido. Espere um pouco ou use outra chave.',
  sem_ferramentas: 'O modelo respondeu, mas não usou a ferramenta de teste. Escolha outro modelo.',
  demorou: 'O provedor não respondeu em 20 segundos. Tente de novo.',
  requisicao_recusada: 'O provedor recusou o pedido para este modelo. Alguns não aceitam ferramentas neste formato. Escolha outro, como o sugerido.',
  endereco_recusado: 'Este endereço aponta para uma rede interna. Use uma API pública.',
  indisponivel: 'Não foi possível falar com o provedor. Verifique a internet e tente de novo.',
}
const falha = (motivo: string) => FALHAS[motivo] ?? FALHAS.indisponivel!

export function ConfiguracaoIa({ sair }: { sair: () => void }) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [provedor, setProvedor] = useState('')
  const [modelo, setModelo] = useState('')
  const [chave, setChave] = useState('')
  const [url, setUrl] = useState('')
  const [modelos, setModelos] = useState<string[]>([])
  const [ocupado, setOcupado] = useState('')
  const [aviso, setAviso] = useState<Aviso>(null)

  const tratar = (e: unknown) => {
    if (e instanceof ErroApi && e.status === 401) return sair()
    setAviso({ tipo: 'erro', texto: explicar(e) })
  }
  useEffect(() => {
    chamar<Estado>('GET', '/api/admin/ia').then((r) => {
      setEstado(r)
      // Sem configuracao, comeca pelo Gemini, que tem plano gratuito.
      const inicial = r.atual?.provedor ?? 'gemini'
      setProvedor(inicial)
      setUrl(r.atual?.url_base ?? '')
      setModelo(r.atual?.modelo ?? r.provedores.find((p) => p.id === inicial)?.sugestao ?? '')
    }).catch(tratar)
  }, [])

  if (!estado) {
    return <main className="pagina"><p className="apoio" role="status">{aviso?.texto ?? 'Carregando…'}</p></main>
  }
  const { atual, provedores } = estado
  const nome = (id: string) => provedores.find((p) => p.id === id)?.nome ?? id
  const pedeUrl = provedores.find((p) => p.id === provedor)?.pede_url ?? false
  // Outro destino exige digitar a chave de novo.
  const mesmoProvedor = atual?.provedor === provedor && (!pedeUrl || atual.url_base === url.trim().replace(/\/+$/, ''))

  function trocarProvedor(id: string) {
    setProvedor(id)
    setModelo(atual?.provedor === id ? atual.modelo : provedores.find((p) => p.id === id)?.sugestao ?? '')
    setModelos([])
    setChave('')
    setAviso(null)
  }

  async function testar() {
    setOcupado('testar')
    setAviso({ tipo: 'neutro', texto: 'Testando a conexão…' })
    try {
      const r = await chamar<Teste>('POST', '/api/admin/ia/testar', {})
      setAviso(r.ok
        ? { tipo: 'ok', texto: `Conexão funcionando. O modelo respondeu em ${(r.latencia_ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s e usou ${r.tokens.entrada + r.tokens.saida} tokens.` }
        : { tipo: 'erro', texto: falha(r.motivo) })
    } catch (e) { tratar(e) } finally { setOcupado('') }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault()
    setOcupado('salvar')
    setAviso(null)
    try {
      setEstado(await chamar<Estado>('PUT', '/api/admin/ia', { provedor, modelo, ...(pedeUrl && { url_base: url }), ...(chave && { chave }) }))
      setChave('')
    } catch (e) {
      tratar(e)
      setOcupado('')
      return
    }
    await testar()
  }

  async function buscarModelos() {
    setOcupado('modelos')
    try {
      const r = await chamar<{ modelos: string[] } | { motivo: string }>('GET', '/api/admin/ia/modelos')
      if ('modelos' in r) {
        setModelos(r.modelos)
        setAviso({ tipo: 'neutro', texto: `${r.modelos.length} modelos encontrados. Escolha no campo Modelo.` })
      } else setAviso({ tipo: 'erro', texto: falha(r.motivo) })
    } catch (e) { tratar(e) } finally { setOcupado('') }
  }

  return (
    <main className="pagina">
      <header className="topo">
        <h1>IA do atendimento</h1>
        <div className="acoes"><a href="/admin/metricas">Métricas</a><button type="button" className="botao discreto" onClick={sair}>Sair</button></div>
      </header>

      {atual
        ? <dl className="resumo">
            <div><dt>Provedor</dt><dd>{nome(atual.provedor)}</dd></div>
            {atual.url_base && <div><dt>Endereço</dt><dd>{atual.url_base}</dd></div>}
            <div><dt>Modelo</dt><dd>{atual.modelo}</dd></div>
            <div><dt>Chave</dt><dd>termina em {atual.chave_final}</dd></div>
          </dl>
        : <p className="apoio">Nenhuma IA configurada. Escolha o provedor e cole a chave para ligar o assistente.</p>}

      <form onSubmit={salvar}>
        <fieldset>
          <legend>Provedor</legend>
          <div className="opcoes">
            {provedores.map((p) => (
              <label key={p.id} className="opcao">
                <input type="radio" name="provedor" value={p.id} checked={provedor === p.id} onChange={() => trocarProvedor(p.id)} />
                <span>{p.nome}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {pedeUrl && <>
          <label htmlFor="url">URL base da API</label>
          <input id="url" type="url" required maxLength={300} autoComplete="off" spellCheck={false} placeholder="https://api.exemplo.com/v1"
            value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby="ajuda-url" />
          <p id="ajuda-url" className="ajuda">Precisa usar o formato Chat Completions da OpenAI, aceitar ferramentas e ter endereço público com HTTPS.</p>
        </>}

        <label htmlFor="modelo">Modelo</label>
        <input id="modelo" required maxLength={100} list="modelos" autoComplete="off" spellCheck={false}
          value={modelo} onChange={(e) => setModelo(e.target.value)} />
        <datalist id="modelos">{modelos.map((m) => <option key={m} value={m} />)}</datalist>

        <label htmlFor="chave">Chave da API</label>
        <input id="chave" type="password" autoComplete="off" spellCheck={false} required={!mesmoProvedor}
          placeholder={mesmoProvedor ? `Manter a atual, que termina em ${atual!.chave_final}` : 'Cole a chave aqui'}
          value={chave} onChange={(e) => setChave(e.target.value)} aria-describedby="ajuda-chave" />
        <p id="ajuda-chave" className="ajuda">Ela é guardada cifrada e não volta para esta tela. Só os 4 últimos caracteres ficam visíveis.</p>

        <p className={`aviso ${aviso?.tipo ?? ''}`} role="status">{aviso?.texto}</p>

        <div className="acoes">
          <button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar e testar'}</button>
          {atual && mesmoProvedor && <>
            <button type="button" className="botao discreto" disabled={!!ocupado} onClick={testar}>Testar conexão</button>
            <button type="button" className="botao discreto" disabled={!!ocupado} onClick={buscarModelos}>
              {ocupado === 'modelos' ? 'Buscando…' : 'Ver modelos disponíveis'}
            </button>
          </>}
        </div>
      </form>
    </main>
  )
}
