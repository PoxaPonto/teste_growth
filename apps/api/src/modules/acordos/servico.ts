import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'
import type { AcordoErp, ClienteErp } from '../../erp/cliente.ts'
import { hoje } from '../../lib/datas.ts'
import type { ServicoCobranca } from '../cobranca/servico.ts'
import { publicar, transferirParaHumano, type Anexo } from '../conversas/repositorio.ts'
import { avaliarParcelamento, montarPlano, type Avaliacao, type MotivoPlanoInvalido, type Plano } from './politica.ts'
import { temAcordoAtivo } from './repositorio.ts'

export type ResultadoProposta =
  | { ok: true; anexo: Extract<Anexo, { tipo: 'proposta' }> }
  | { ok: false; motivo: MotivoPlanoInvalido | Exclude<Avaliacao, { situacao: 'elegivel' }>['motivo'] }

export type ResultadoConfirmacao =
  | { resultado: 'criado' | 'incerto' | 'recusado' | 'expirado' | 'processando' | 'acordo_em_andamento' }

interface Linha { estado: string; calculado_em: string; boletos: number[]; entrada: number; parcelas: number[] }

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (d: string) => d.split('-').reverse().join('/')

export function criarServicoAcordos(pool: pg.Pool, erp: ClienteErp, cobranca: ServicoCobranca) {
  async function avaliar(associadoId: number): Promise<Avaliacao> {
    if (await temAcordoAtivo(pool, associadoId)) return { situacao: 'recusado', motivo: 'acordo_em_andamento' }
    const { itens } = await cobranca.consultarDivida(associadoId)
    return avaliarParcelamento(itens, false, hoje())
  }

  /** Congela um plano para o associado confirmar. Nada vai para o ERP aqui. */
  async function propor(conversaId: string, associadoId: number, parcelas: number, entrada?: number): Promise<ResultadoProposta> {
    const avaliacao = await avaliar(associadoId)
    if (avaliacao.situacao !== 'elegivel') return { ok: false, motivo: avaliacao.motivo }
    const montado = montarPlano(avaliacao.total, parcelas, entrada)
    if (!montado.ok) return { ok: false, motivo: montado.motivo }
    const plano: Plano = montado.plano
    const id = await emTransacao(pool, async (tx) => {
      // So a proposta mais recente pode ser confirmada.
      await tx.query("UPDATE atendimento.acordos SET estado = 'expirado', atualizado_em = now() WHERE associado_id = $1 AND estado = 'proposta'", [associadoId])
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO atendimento.acordos (conversa_id, associado_id, boletos, total, entrada, parcelas, calculado_em)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [conversaId, associadoId, avaliacao.boletos, plano.total, plano.entrada, plano.parcelas, hoje()])
      return rows[0]!.id
    })
    return { ok: true, anexo: { tipo: 'proposta', acordo_id: id, ...plano } }
  }

  const mudarEstado = (tx: pg.PoolClient, id: string, estado: string, erpId: number | null = null) => tx.query(
    'UPDATE atendimento.acordos SET estado = $2, erp_acordo_id = $3, atualizado_em = now() WHERE id = $1', [id, estado, erpId])

  /** Grava `enviando` ANTES de chamar o ERP: dali em diante, ninguem envia de novo. */
  const reservarEnvio = (id: string, conversaId: string) => emTransacao(pool, async (tx): Promise<ResultadoConfirmacao | Linha | null> => {
    const { rows: [a] } = await tx.query<Linha>(
      `SELECT estado, calculado_em::text, boletos, entrada, parcelas FROM atendimento.acordos
       WHERE id = $1 AND conversa_id = $2 FOR UPDATE`, [id, conversaId])
    if (!a) return null
    if (a.estado === 'enviando') return { resultado: 'processando' }
    if (a.estado === 'criado' || a.estado === 'incerto' || a.estado === 'recusado') return { resultado: a.estado }
    if (a.estado !== 'proposta') return { resultado: 'expirado' }
    if (a.calculado_em !== hoje()) {
      await mudarEstado(tx, id, 'expirado')
      return { resultado: 'expirado' }
    }
    await mudarEstado(tx, id, 'enviando')
    return a
  }).catch((erro: { constraint?: string }) => {
    if (erro.constraint === 'acordo_ativo_unico') return { resultado: 'acordo_em_andamento' } as const
    throw erro
  })

  /** Chamado pelo botao de confirmar. Clicar de novo devolve o mesmo resultado. null: proposta de outra conversa. */
  async function confirmar(id: string, conversaId: string, associadoId: number): Promise<ResultadoConfirmacao | null> {
    const reserva = await reservarEnvio(id, conversaId)
    if (!reserva || 'resultado' in reserva) return reserva
    const r = await erp.criarAcordo({
      associadoId, boletos: reserva.boletos, parcelas: reserva.parcelas.length, entrada: reserva.entrada,
    })
    await emTransacao(pool, async (tx) => {
      // Mesma ordem de travas do resto do sistema: conversa primeiro.
      await tx.query('SELECT 1 FROM atendimento.conversas WHERE id = $1 FOR UPDATE', [conversaId])
      await mudarEstado(tx, id, r.situacao, r.situacao === 'criado' ? r.acordo.acordo_id : null)
      if (r.situacao === 'criado') await publicar(tx, conversaId, 'bot', textoCriado(r.acordo, reserva.entrada))
      if (r.situacao === 'recusado') {
        await publicar(tx, conversaId, 'bot', 'O sistema não aceitou o acordo, e nada foi registrado. Um boleto pode ter sido pago nesse meio tempo. Quer que eu consulte sua dívida de novo?')
      }
      if (r.situacao === 'incerto') await transferirParaHumano(tx, conversaId, 'acordo_incerto')
    })
    return { resultado: r.situacao }
  }

  async function recusar(id: string, conversaId: string) {
    const { rowCount } = await pool.query(
      "UPDATE atendimento.acordos SET estado = 'expirado', atualizado_em = now() WHERE id = $1 AND conversa_id = $2 AND estado = 'proposta'", [id, conversaId])
    if (rowCount) await publicar(pool, conversaId, 'bot', 'Tudo bem, a proposta foi descartada e nada foi registrado.')
    return rowCount === 1
  }

  /**
   * Um envio interrompido por queda do processo pode ter chegado ao ERP.
   * Espera 30 s, bem acima do limite do ERP, para nao mexer em um envio que outro processo ainda faz.
   */
  async function recuperarInterrompidos() {
    const { rows } = await pool.query<{ id: string; conversa_id: string | null }>(
      "SELECT id, conversa_id FROM atendimento.acordos WHERE estado = 'enviando' AND atualizado_em < now() - interval '30 seconds'")
    for (const a of rows) {
      await emTransacao(pool, async (tx) => {
        const { rowCount } = await tx.query(
          "UPDATE atendimento.acordos SET estado = 'incerto', atualizado_em = now() WHERE id = $1 AND estado = 'enviando'", [a.id])
        if (rowCount && a.conversa_id) await transferirParaHumano(tx, a.conversa_id, 'acordo_incerto')
      })
    }
    return rows.length
  }

  return { avaliar, propor, confirmar, recusar, recuperarInterrompidos }
}
export type ServicoAcordos = ReturnType<typeof criarServicoAcordos>

function textoCriado(acordo: AcordoErp, entrada: number) {
  const linhas = acordo.parcelas.map((p) => `${p.numero}ª parcela: ${reais(p.valor)}, vence em ${dataBr(p.vencimento)}`)
  return [
    `Acordo nº ${acordo.acordo_id} registrado.`, `Entrada: ${reais(entrada)}`, ...linhas,
    'Atenção: o atraso de qualquer parcela cancela o acordo e a dívida original volta a valer.',
  ].join('\n')
}
