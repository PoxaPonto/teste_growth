import { useEffect, useState } from 'react'
import { chamar, ErroApi, explicar } from '../api.ts'
import { cpfBr, dataBr } from '../comum/formato.ts'

interface Associado { nome: string; cpf: string; nascimento: string; cenario: string; frase: string }

/** Dados ficticios para quem avalia. Se o modo de demonstracao estiver desligado, nao aparece nada. */
export function Colinha({ preencher, aoRecomecar }: { preencher: (texto: string) => void; aoRecomecar: () => void }) {
  const [associados, setAssociados] = useState<Associado[]>([])
  const [aberta, setAberta] = useState(false)
  const [situacao, setSituacao] = useState('')
  useEffect(() => {
    chamar<{ associados: Associado[] }>('GET', '/api/demonstracao').then((r) => setAssociados(r.associados)).catch(() => {})
  }, [])
  if (!associados.length) return null

  const usar = (texto: string) => { preencher(texto); setAberta(false) }
  async function recomecar() {
    if (!confirm('Apagar todas as conversas, acordos e bloqueios de teste? A configuração da IA fica como está.')) return
    setSituacao('Recomeçando…')
    try {
      await chamar('POST', '/api/demonstracao/recomecar', { confirmar: true })
      setSituacao('Pronto. Tudo voltou ao início.')
      aoRecomecar()
    } catch (e) {
      const semLogin = e instanceof ErroApi && (e.status === 401 || e.status === 403)
      setSituacao(semLogin ? 'Só o administrador pode recomeçar. Abra Configuração da IA, entre e clique de novo aqui.' : explicar(e))
    }
  }
  return (
    <aside className={`colinha ${aberta ? 'aberta' : ''}`} aria-label="Dados para teste">
      <button type="button" className="abrir-colinha" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
        {aberta ? 'Fechar dados para teste' : 'Dados para teste'}
      </button>
      <div className="conteudo-colinha">
        <h2>Dados para teste</h2>
        <p className="ajuda">Pessoas fictícias. Clique para preencher a mensagem e depois envie.</p>
        <ul>{associados.map((a) => (
          <li key={a.cpf}>
            <h3>{a.nome}</h3>
            <p>{a.cenario}</p>
            <div className="dados">
              <button type="button" aria-label={`Preencher o CPF de ${a.nome}`} onClick={() => usar(cpfBr(a.cpf))}>{cpfBr(a.cpf)}</button>
              <button type="button" aria-label={`Preencher o nascimento de ${a.nome}`} onClick={() => usar(dataBr(a.nascimento))}>{dataBr(a.nascimento)}</button>
            </div>
            <button type="button" className="frase" onClick={() => usar(a.frase)}>{a.frase}</button>
          </li>
        ))}</ul>
        <nav aria-label="Outras telas">
          <a href="/atendente" target="_blank" rel="noreferrer">Painel do atendente</a>
          <a href="/admin" target="_blank" rel="noreferrer">Configuração da IA</a>
          <a href="/admin/metricas" target="_blank" rel="noreferrer">Métricas</a>
        </nav>
        <button type="button" className="botao discreto" onClick={recomecar}>Recomeçar os testes</button>
        <p className="ajuda" role="status">{situacao}</p>
      </div>
    </aside>
  )
}
