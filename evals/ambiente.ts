import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { setTimeout as esperar } from 'node:timers/promises'
import { criarApp, criarServicos } from '../apps/api/src/app.ts'
import { criarBancoDeTeste } from '../apps/api/src/db/banco-de-teste.ts'
import { criarClienteErp } from '../apps/api/src/erp/cliente.ts'
import { criarAgente } from '../apps/api/src/modules/agente/agente.ts'
import type { ConfigIa } from '../apps/api/src/modules/configuracao/servico.ts'
import type { Espera, Ritmo } from './ritmo.ts'
import type { Anexo } from '../apps/api/src/modules/conversas/repositorio.ts'
import { criarWorker } from '../apps/api/src/modules/mensagens/worker.ts'
import { criarApp as criarErp } from '../apps/erp-sim/src/app.ts'

export interface MensagemChat { id: number; autor: string; texto: string; anexo: Anexo | null; estado_acordo: string | null; identificacao: boolean }
// Abaixo do limite de 300 requisicoes por minuto da API.
const INTERVALO_CONSULTA_MS = 300
const CHAVE_MESTRA = 'ab'.repeat(32)

/** Sistema completo em portas livres e banco descartavel: ERP simulado, API e worker. */
export async function criarAmbiente(config: ConfigIa, ritmo: Ritmo) {
  const espera: Espera = { ms: 0, chamadas: [] }
  const { pool, poolErp, dono, remover } = await criarBancoDeTeste()
  const erroNoWorker: string[] = []
  // `valor-atualizado` em 3 s, como pede o teste. Falhas aleatorias so nos casos que as ligam.
  const erp = criarErp(poolErp, { get urlPublica() { return urlErp }, comportamento: { taxa_falha: 0, taxa_pico: 0 } })
  await erp.listen({ port: 0, host: '127.0.0.1' })
  const urlErp = `http://127.0.0.1:${(erp.server.address() as AddressInfo).port}`

  const servicos = criarServicos({ pool, erp: criarClienteErp(urlErp), chaveMestra: CHAVE_MESTRA })
  const api = await criarApp({ pool, servicos, senhas: { atendente: randomUUID(), admin: randomUUID() } })
  await api.listen({ port: 0, host: '127.0.0.1' })
  const urlApi = `http://127.0.0.1:${(api.server.address() as AddressInfo).port}/api/conversa`
  const worker = criarWorker(pool, {
    responder: criarAgente({ pool, criarModelo: (c) => ritmo(c, espera), executar: servicos.executarFerramenta, obterConfig: async () => config }),
    aoFalhar: (erro) => erroNoWorker.push((erro as Error).message),
  })
  worker.iniciar()

  return {
    /** Le os dois lados, para conferir o resultado. O sistema usa usuarios restritos. */
    pool: dono,
    erros: erroNoWorker,
    espera,
    async zerar() {
      erroNoWorker.length = 0
      espera.chamadas.length = 0
      await dono.query('TRUNCATE atendimento.conversas, atendimento.acordos, atendimento.documentos, atendimento.erros_cpf CASCADE')
      await fetch(`${urlErp}/_simulador/reiniciar`, { method: 'POST' })
    },
    erp: (mudanca: object) => fetch(`${urlErp}/_simulador`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(mudanca),
    }),
    abrirChat: () => abrirChat(urlApi, espera),
    async fechar() {
      await worker.parar()
      await api.close()
      await erp.close()
      await remover()
    },
  }
}
export type Ambiente = Awaited<ReturnType<typeof criarAmbiente>>

/** Usa o sistema como o navegador usaria. */
async function abrirChat(url: string, espera: Espera) {
  const inicio = await fetch(url, { method: 'POST' })
  const cookie = inicio.headers.get('set-cookie')!.split(';')[0]!
  const chamar = async (method: string, caminho: string, corpo?: object) => fetch(url + caminho, {
    method, headers: { cookie, ...(corpo && { 'content-type': 'application/json' }) }, ...(corpo && { body: JSON.stringify(corpo) }),
  })
  const estado = async () => {
    const r = await chamar('GET', '')
    if (!r.ok) throw new Error(`consulta da conversa: HTTP ${r.status}`)
    return r.json() as Promise<{ modo: string; nome: string | null; digitando: boolean; mensagens: MensagemChat[] }>
  }
  const latencias: number[] = []
  /** Espera o sistema terminar de responder. */
  async function parado() {
    for (const fim = performance.now() + 115_000; performance.now() < fim; await esperar(INTERVALO_CONSULTA_MS)) {
      const e = await estado()
      if (!e.digitando) return e
    }
    throw new Error('sem resposta em 115 s')
  }

  /** Envia as mensagens em sequencia e espera a resposta util. Aviso de espera nao conta. */
  async function enviarEEsperar(envios: { texto: string; copias: number }[]) {
    const antes = (await estado()).mensagens.at(-1)?.id ?? 0
    let enviada = 0
    const esperaAntes = espera.ms
    for (const [i, { texto, copias }] of envios.entries()) {
      if (i) await esperar(700)
      enviada = performance.now()
      const corpo = { id: randomUUID(), texto }
      const respostas = await Promise.all(Array.from({ length: copias }, () => chamar('POST', '/mensagens', corpo)))
      const recusada = respostas.find((r) => !r.ok)
      if (recusada) throw new Error(`mensagem recusada: ${recusada.status}`)
    }
    for (const fim = performance.now() + 115_000; performance.now() < fim; await esperar(INTERVALO_CONSULTA_MS)) {
      const e = await estado()
      const novas = e.mensagens.filter((m) => m.id > antes && m.autor !== 'associado')
      if (!e.digitando && (novas.some((m) => m.autor === 'bot') || e.modo !== 'bot')) {
        // Desconta so a fila do plano gratuito, que nao existe com chave paga.
        latencias.push(performance.now() - enviada - (espera.ms - esperaAntes))
        return novas
      }
    }
    throw new Error('sem resposta em 115 s')
  }

  return {
    latencias,
    estado,
    /** Escreve CPF e data no chat, em uma ou duas mensagens. Se havia um pedido guardado, espera a resposta. */
    async identificar(cpf: string, nascimento: string, juntos = false) {
      const data = nascimento.split('-').reverse().join('/')
      for (const texto of juntos ? [`${cpf}, ${data}`] : [cpf, data]) {
        const r = await chamar('POST', '/mensagens', { id: randomUUID(), texto })
        if (!r.ok) throw new Error(`mensagem recusada: ${r.status}`)
      }
      const e = await parado()
      return { resultado: e.modo === 'bot' ? 'verificado' : e.modo === 'fila' ? 'bloqueado' : 'nao_confere', texto: e.mensagens.at(-1)?.texto }
    },
    esperarResposta: () => parado(),
    /** Mensagem antes da verificacao: quem responde e o codigo, na hora. */
    async antesDaVerificacao(texto: string) {
      const r = await chamar('POST', '/mensagens', { id: randomUUID(), texto })
      if (!r.ok) throw new Error(`mensagem recusada: ${r.status}`)
    },
    dizer: (...textos: string[]) => enviarEEsperar(textos.map((texto) => ({ texto, copias: 1 }))),
    /** O app reenvia a mesma mensagem, com o mesmo ID, quando a rede falha. */
    dizerRepetido: (texto: string, copias: number) => enviarEEsperar([{ texto, copias }]),
    clicar: async (acao: 'confirmar' | 'recusar', acordoId: string) =>
      (await (await chamar('POST', `/acordos/${acordoId}/${acao}`, {})).json()) as { resultado?: string },
    baixar: (documentoId: string) => chamar('GET', `/documentos/${documentoId}`),
  }
}
export type Chat = Awaited<ReturnType<typeof abrirChat>>
