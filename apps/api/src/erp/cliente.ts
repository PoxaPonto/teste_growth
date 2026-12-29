import { setTimeout as esperar } from 'node:timers/promises'
import { z } from 'zod'
import { criarVagas, SemVaga } from '../lib/vagas.ts'

/** O ERP falhou, demorou ou respondeu algo inesperado. Nunca significa "nao encontrado". */
export class ErroErp extends Error {}

const esquemaAssociado = z.object({
  id: z.number().int(),
  nome: z.string(),
  cpf: z.string(),
  data_nascimento: z.string(),
  veiculos: z.array(z.object({ placa: z.string(), modelo: z.string() })),
})
export type Associado = z.infer<typeof esquemaAssociado>

// O ERP fala em reais; daqui para dentro tudo e centavo inteiro.
const centavos = z.number().transform((v) => Math.round(v * 100))
const esquemaBoletos = z.array(z.object({
  id: z.number().int(),
  competencia: z.string(),
  vencimento: z.iso.date(),
  valor_original: centavos,
  placa: z.string(),
  status: z.enum(['aberto', 'pago', 'cancelado']),
}))
const esquemaValor = z.object({
  valor_original: centavos, multa: centavos, juros: centavos, total: centavos, calculado_em: z.string(),
})
const esquemaSegundaVia = z.object({ linha_digitavel: z.string(), url_pdf: z.url(), novo_vencimento: z.iso.date() })
const esquemaPagamentos = z.array(z.object({ boleto_id: z.number().int(), valor: centavos, pago_em: z.string() }))
const esquemaAcordo = z.object({
  acordo_id: z.number().int(),
  parcelas: z.array(z.object({ numero: z.number().int(), valor: centavos, vencimento: z.iso.date() })),
})
export type Boleto = z.infer<typeof esquemaBoletos>[number]
export type ValorAtualizado = z.infer<typeof esquemaValor>
export type SegundaVia = z.infer<typeof esquemaSegundaVia>
export type Pagamento = z.infer<typeof esquemaPagamentos>[number]
export type AcordoErp = z.infer<typeof esquemaAcordo>

/** `incerto`: o ERP pode ter gravado o acordo. Nunca reenviar. */
export type ResultadoAcordo = { situacao: 'criado'; acordo: AcordoErp } | { situacao: 'recusado' } | { situacao: 'incerto' }

export interface PedidoAcordo { associadoId: number; boletos: number[]; parcelas: number; entrada: number }

/** A baixa de boleto existe no ERP, mas de proposito nao existe aqui. */
export interface ClienteErp {
  buscarAssociado(cpf: string): Promise<Associado | null>
  boletosAbertos(associadoId: number): Promise<Boleto[]>
  todosBoletos(associadoId: number): Promise<Boleto[]>
  /** null: o boleto nao existe ou nao esta mais aberto. */
  valorAtualizado(boletoId: number): Promise<ValorAtualizado | null>
  pagamentos(associadoId: number): Promise<Pagamento[]>
  segundaVia(boletoId: number): Promise<SegundaVia | null>
  criarAcordo(pedido: PedidoAcordo): Promise<ResultadoAcordo>
  /** null: o ERP nao tem mais este documento. */
  baixarPdf(url: string): Promise<Buffer | null>
}

interface Opcoes {
  timeoutMs?: number
  esperaRepeticaoMs?: number
  /** Chamadas ao mesmo tempo, por processo. Protege o ERP nos picos. */
  simultaneas?: number
  esperaVagaMs?: number
}

export function criarClienteErp(urlBase: string, opcoes: Opcoes = {}): ClienteErp {
  // Os picos do ERP chegam a 10 s.
  const { timeoutMs = 12_000, esperaRepeticaoMs = 200, simultaneas = 20, esperaVagaMs = 10_000 } = opcoes
  const comVaga = criarVagas(simultaneas, esperaVagaMs)

  /**
   * So para o que pode ser repetido sem dano: tenta de novo uma vez em 5xx ou queda de conexao.
   * Devolve null em 404 e 409.
   */
  async function consultar<T>(caminho: string, esquema: z.ZodType<T>, method = 'GET'): Promise<T | null> {
    for (let tentativa = 1; ; tentativa++) {
      let resposta: Response | undefined
      let demorou = false
      try {
        // O tempo limite so comeca a contar depois de ter a vaga.
        const [r, dados] = await comVaga(async () => {
          resposta = await fetch(urlBase + caminho, { method, signal: AbortSignal.timeout(timeoutMs) })
          return [resposta, resposta.ok ? await resposta.json() as unknown : null] as const
        })
        if (r.status === 404 || r.status === 409) return null
        if (r.ok) {
          const corpo = esquema.safeParse(dados)
          if (corpo.success) return corpo.data
          throw new ErroErp('Resposta do ERP fora do formato')
        }
      } catch (erro) {
        if (erro instanceof ErroErp) throw erro
        if (erro instanceof SemVaga) throw new ErroErp('ERP com consultas demais')
        demorou = (erro as Error).name === 'TimeoutError'
      }
      const repetir = !demorou && (!resposta || resposta.ok || resposta.status >= 500)
      // A mensagem nao leva o caminho, que pode conter CPF.
      if (!repetir || tentativa === 2) throw new ErroErp(demorou ? 'ERP demorou demais' : 'ERP indisponivel')
      await esperar(esperaRepeticaoMs)
    }
  }

  return {
    buscarAssociado: (cpf) => consultar(`/associados?cpf=${encodeURIComponent(cpf)}`, esquemaAssociado),
    boletosAbertos: async (id) => (await consultar(`/associados/${id}/boletos?status=aberto`, esquemaBoletos)) ?? [],
    todosBoletos: async (id) => (await consultar(`/associados/${id}/boletos`, esquemaBoletos)) ?? [],
    valorAtualizado: (id) => consultar(`/boletos/${id}/valor-atualizado`, esquemaValor),
    pagamentos: async (id) => (await consultar(`/pagamentos?associado_id=${id}`, esquemaPagamentos)) ?? [],
    // Repetir e inofensivo: gera outra via do mesmo boleto.
    segundaVia: (id) => consultar(`/boletos/${id}/segunda-via`, esquemaSegundaVia, 'POST'),

    /** Uma unica chamada, sem repeticao: cada POST registra um novo acordo. */
    async criarAcordo(pedido) {
      try {
        // Ja foi confirmado pelo associado, entao passa na frente das consultas.
        return await comVaga(async (): Promise<ResultadoAcordo> => {
          const resposta = await fetch(`${urlBase}/acordos`, {
            method: 'POST',
            signal: AbortSignal.timeout(timeoutMs),
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              associado_id: pedido.associadoId, boletos: pedido.boletos,
              parcelas: pedido.parcelas, valor_entrada: pedido.entrada / 100,
            }),
          })
          if (resposta.status >= 400 && resposta.status < 500) return { situacao: 'recusado' }
          if (resposta.status !== 201) return { situacao: 'incerto' }
          return { situacao: 'criado', acordo: esquemaAcordo.parse(await resposta.json()) }
        }, true)
      } catch (erro) {
        // Sem vaga, o pedido nem saiu daqui: nada foi registrado.
        if (erro instanceof SemVaga) return { situacao: 'recusado' }
        // Tempo esgotado, conexao caida ou resposta ilegivel.
      }
      return { situacao: 'incerto' }
    },

    async baixarPdf(url) {
      if (new URL(url).origin !== new URL(urlBase).origin) throw new ErroErp('PDF fora do ERP')
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        try {
          const [status, pdf] = await comVaga(async () => {
            const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
            return [r.status, r.ok ? Buffer.from(await r.arrayBuffer()) : null] as const
          })
          if (status === 404) return null
          if (pdf?.subarray(0, 5).toString() === '%PDF-') return pdf
        } catch { /* tenta de novo */ }
      }
      throw new ErroErp('PDF indisponivel')
    },
  }
}
