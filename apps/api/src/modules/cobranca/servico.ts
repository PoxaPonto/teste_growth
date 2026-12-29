import type pg from 'pg'
import { comoChat } from '../../db/papeis.ts'
import type { ClienteErp } from '../../erp/cliente.ts'
import { diasEntre, hoje } from '../../lib/datas.ts'
import type { Anexo } from '../conversas/repositorio.ts'

export interface ItemDivida {
  boletoId: number
  placa: string
  competencia: string
  vencimento: string
  diasAtraso: number
  original: number
  multa: number
  juros: number
  total: number
}
type AnexoBoleto = Extract<Anexo, { tipo: 'boleto' }>

export interface Divida {
  itens: ItemDivida[]
  totalVencido: number
  totalAVencer: number
  calculadoEm: string
}

const CONSULTAS_SIMULTANEAS = 5
const VALIDADE_PREPARO_MS = 60_000

export function criarServicoCobranca(pool: pg.Pool, erp: ClienteErp) {
  const preparadas = new Map<number, { em: number; divida: Promise<Divida | null> }>()

  /**
   * Boletos em aberto com multa e juros calculados pelo ERP. Se um valor falhar, tudo falha:
   * um total parcial pareceria a divida inteira.
   */
  async function consultarDivida(associadoId: number): Promise<Divida> {
    const pronta = preparadas.get(associadoId)
    preparadas.delete(associadoId)
    if (pronta && Date.now() - pronta.em < VALIDADE_PREPARO_MS) {
      const divida = await pronta.divida
      if (divida) return divida
    }
    return buscarDivida(associadoId)
  }

  /**
   * Adianta a consulta de 3 s assim que a identidade e confirmada. Fica so no servidor,
   * serve uma unica vez e, se falhar, a consulta normal acontece.
   */
  function prepararDivida(associadoId: number) {
    const registro = { em: Date.now(), divida: buscarDivida(associadoId).catch(() => null) }
    preparadas.set(associadoId, registro)
    setTimeout(() => {
      if (preparadas.get(associadoId) === registro) preparadas.delete(associadoId)
    }, VALIDADE_PREPARO_MS).unref()
  }

  async function buscarDivida(associadoId: number): Promise<Divida> {
    const boletos = await erp.boletosAbertos(associadoId)
    const dia = hoje()
    const itens: (ItemDivida | null)[] = []
    for (let i = 0; i < boletos.length; i += CONSULTAS_SIMULTANEAS) {
      itens.push(...await Promise.all(boletos.slice(i, i + CONSULTAS_SIMULTANEAS).map(async (b) => {
        const base = {
          boletoId: b.id, placa: b.placa, competencia: b.competencia, vencimento: b.vencimento,
          diasAtraso: Math.max(0, diasEntre(b.vencimento, dia)),
        }
        // Sem atraso nao ha encargo, entao evita a consulta de 3 s.
        if (!base.diasAtraso) return { ...base, original: b.valor_original, multa: 0, juros: 0, total: b.valor_original }
        const v = await erp.valorAtualizado(b.id)
        // Foi pago entre as duas consultas.
        return v && { ...base, original: v.valor_original, multa: v.multa, juros: v.juros, total: v.total }
      })))
    }
    const abertos = itens.filter((i) => i !== null)
    const somar = (lista: ItemDivida[]) => lista.reduce((s, i) => s + i.total, 0)
    return {
      itens: abertos,
      totalVencido: somar(abertos.filter((i) => i.diasAtraso > 0)),
      totalAVencer: somar(abertos.filter((i) => i.diasAtraso === 0)),
      calculadoEm: new Date().toISOString(),
    }
  }

  /** Devolve null se o boleto nao for deste associado ou nao estiver aberto. */
  async function emitirSegundaVia(associadoId: number, boletoId: number): Promise<AnexoBoleto | null> {
    const boleto = (await erp.boletosAbertos(associadoId)).find((b) => b.id === boletoId)
    if (!boleto) return null
    // Reaproveita a via ainda valida em vez de gerar outra a cada pedido.
    let { rows: [doc] } = await pool.query<{ id: string; linha_digitavel: string; vencimento: string }>(
      `SELECT id, linha_digitavel, vencimento::text FROM atendimento.documentos
       WHERE associado_id = $1 AND boleto_id = $2 AND vencimento >= $3 ORDER BY criado_em DESC LIMIT 1`,
      [associadoId, boletoId, hoje()])
    if (!doc) {
      const via = await erp.segundaVia(boletoId)
      if (!via) return null
      doc = (await pool.query(
        `INSERT INTO atendimento.documentos (associado_id, boleto_id, url_origem, linha_digitavel, vencimento)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, linha_digitavel, vencimento::text`,
        [associadoId, boletoId, via.url_pdf, via.linha_digitavel, via.novo_vencimento])).rows[0]!
    }
    // Os 10 ultimos digitos da linha sao o valor cobrado.
    const valor = Number(doc!.linha_digitavel.replace(/\D/g, '').slice(-10))
    return {
      tipo: 'boleto', documento_id: doc!.id, placa: boleto.placa, competencia: boleto.competencia,
      valor, vencimento: doc!.vencimento, linha_digitavel: doc!.linha_digitavel,
      sem_encargos: diasEntre(boleto.vencimento, hoje()) > 0 && valor <= boleto.valor_original,
    }
  }

  /** Pagamentos ja compensados, os mais recentes primeiro, e o que continua em aberto. */
  async function situacaoPagamentos(associadoId: number) {
    const [pagamentos, boletos] = await Promise.all([erp.pagamentos(associadoId), erp.todosBoletos(associadoId)])
    const confirmados = pagamentos.slice(0, 6).flatMap((p) => {
      const b = boletos.find((x) => x.id === p.boleto_id)
      return b ? [{ placa: b.placa, competencia: b.competencia, valor: p.valor, pagoEm: p.pago_em }] : []
    })
    return { confirmados, abertos: boletos.filter((b) => b.status === 'aberto') }
  }

  async function baixarDocumento(conversaId: string, associadoId: number, documentoId: string) {
    const { rows: [doc] } = await comoChat(pool, conversaId, (tx) => tx.query<{ url_origem: string; boleto_id: number; linha_digitavel: string; vencimento: string }>(
      `SELECT url_origem, boleto_id, linha_digitavel, vencimento::text FROM atendimento.documentos
       WHERE id = $1 AND associado_id = $2`, [documentoId, associadoId]))
    if (!doc) return null
    const pdf = await erp.baixarPdf(doc.url_origem)
    if (pdf) return pdf
    // O ERP descartou o arquivo. So troca por outra via se o boleto ainda for deste associado e igual ao mostrado no chat.
    const aberto = (await erp.boletosAbertos(associadoId)).some((b) => b.id === doc.boleto_id)
    const via = aberto ? await erp.segundaVia(doc.boleto_id) : null
    if (via?.linha_digitavel !== doc.linha_digitavel || via.novo_vencimento !== doc.vencimento) {
      // Vencida, deixa de ser reaproveitada: o proximo pedido gera uma via nova.
      await pool.query("UPDATE atendimento.documentos SET vencimento = '2000-01-01' WHERE id = $1", [documentoId])
      return null
    }
    await pool.query('UPDATE atendimento.documentos SET url_origem = $2 WHERE id = $1', [documentoId, via.url_pdf])
    return erp.baixarPdf(via.url_pdf)
  }

  return { consultarDivida, prepararDivida, emitirSegundaVia, baixarDocumento, situacaoPagamentos, boletosAbertos: erp.boletosAbertos }
}
export type ServicoCobranca = ReturnType<typeof criarServicoCobranca>
