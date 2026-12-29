import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import './estilos.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from './chat/Chat.tsx'
import { Atendimento } from './painel/Atendimento.tsx'
import { ConfiguracaoIa } from './painel/ConfiguracaoIa.tsx'
import { Entrar } from './painel/Entrar.tsx'
import { Metricas } from './painel/Metricas.tsx'

const caminho = location.pathname.replace(/\/+$/, '')
const tela = caminho === '/admin'
  ? <Entrar papel="admin" titulo="Configuração">{(sair) => <ConfiguracaoIa sair={sair} />}</Entrar>
  : caminho === '/admin/metricas'
    ? <Entrar papel="admin" titulo="Métricas">{(sair) => <Metricas sair={sair} />}</Entrar>
  : caminho === '/atendente'
    ? <Entrar papel="atendente" titulo="Atendimento">{(sair) => <Atendimento sair={sair} />}</Entrar>
    : <Chat />

createRoot(document.getElementById('root')!).render(<StrictMode>{tela}</StrictMode>)
