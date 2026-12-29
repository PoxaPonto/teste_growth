import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/600.css'
import './estilos.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfiguracaoIa } from './painel/ConfiguracaoIa.tsx'
import { Entrar } from './painel/Entrar.tsx'

function Inicio() {
  return (
    <main className="pagina">
      <h1>Autoatendimento de cobrança</h1>
      <p className="apoio">O chat do associado ainda está em construção. A configuração da IA já pode ser usada.</p>
      <p><a className="botao" href="/admin">Configurar a IA</a></p>
    </main>
  )
}

const tela = location.pathname.replace(/\/+$/, '') === '/admin'
  ? <Entrar papel="admin" titulo="Configuração">{(sair) => <ConfiguracaoIa sair={sair} />}</Entrar>
  : <Inicio />

createRoot(document.getElementById('root')!).render(<StrictMode>{tela}</StrictMode>)
