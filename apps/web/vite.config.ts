import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Em desenvolvimento, o Vite injeta um script na pagina e reconecta por websocket e worker. */
const cabecalhos = (script: string, conexao: string, worker: string) => ({
  'Content-Security-Policy': `default-src 'self'; script-src ${script}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; `
    + `connect-src ${conexao}; worker-src ${worker}; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
})
const rede = {
  host: '127.0.0.1',
  port: 5173,
  strictPort: true,
  proxy: { '/api': { target: 'http://127.0.0.1:3001', xfwd: true } },
}

export default defineConfig({
  plugins: [react()],
  server: { ...rede, headers: cabecalhos("'self' 'unsafe-inline'", "'self' ws://127.0.0.1:5173", "'self' blob:") },
  preview: { ...rede, headers: cabecalhos("'self'", "'self'", "'none'") },
})
