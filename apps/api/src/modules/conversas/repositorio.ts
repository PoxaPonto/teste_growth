import { createHash, randomBytes } from 'node:crypto'
import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'

export type Banco = pg.Pool | pg.PoolClient
export type Modo = 'identificacao' | 'bot' | 'fila' | 'humano' | 'encerrada'
export type Autor = 'associado' | 'bot' | 'atendente' | 'sistema'
export type MotivoFila = 'verificacao_bloqueada' | 'demora' | 'falha_tecnica' | 'pedido_do_associado' | 'acordo_incerto'

export interface Conversa {
  id: string
  modo: Modo
  associado_id: number | null
  associado_nome: string | null
  digitando: boolean
}

/** Cartao mostrado no chat. Valores em centavos. */
export type Anexo =
  | { tipo: 'boleto'; documento_id: string; placa: string; competencia: string; valor: number; vencimento: string; linha_digitavel: string; sem_encargos: boolean }
  | { tipo: 'proposta'; acordo_id: string; total: number; entrada: number; parcelas: number[] }

const hashToken = (token: string) => createHash('sha256').update(token).digest()

export async function criarConversa(db: Banco, canal = 'web') {
  const token = randomBytes(32).toString('base64url')
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO atendimento.conversas (canal, token_hash) VALUES ($1, $2) RETURNING id', [canal, hashToken(token)])
  return { id: rows[0]!.id, token }
}

/**
 * Sessao do associado. Expira com 30 min sem mensagem, para dados nao ficarem abertos
 * em aparelho compartilhado; quem espera um humano nao perde o lugar.
 */
export async function buscarPorToken(db: Banco, token: string): Promise<Conversa | null> {
  const { rows } = await db.query<Conversa>(
    `SELECT id, modo, associado_id, associado_nome,
       modo = 'bot' AND processar_em IS NOT NULL AS digitando
     FROM atendimento.conversas
     WHERE token_hash = $1 AND (modo IN ('fila', 'humano') OR ultima_atividade > now() - interval '30 minutes')`,
    [hashToken(token)])
  return rows[0] ?? null
}

export async function publicar(db: Banco, conversaId: string, autor: Autor, texto: string, anexo?: Anexo) {
  await db.query(
    'INSERT INTO atendimento.mensagens (conversa_id, autor, texto, anexo, processada_em) VALUES ($1, $2, $3, $4, now())',
    [conversaId, autor, texto, anexo ? JSON.stringify(anexo) : null])
}

const AVISO_FILA: Record<MotivoFila, string> = {
  verificacao_bloqueada: 'Não consegui confirmar seus dados. Por segurança, passei você para um atendente.',
  demora: 'A consulta demorou mais do que deveria. Passei você para um atendente.',
  falha_tecnica: 'Tive um problema e não consegui concluir seu pedido. Passei você para um atendente.',
  acordo_incerto: 'Não recebi a confirmação do acordo. Ele pode ter sido registrado, então não faça outro. Passei você para um atendente conferir.',
  pedido_do_associado: 'Certo, passei você para um atendente.',
}

/** Coloca a conversa na fila humana e silencia o bot. Chamar dentro de uma transacao. */
export async function transferirParaHumano(tx: pg.PoolClient, conversaId: string, motivo: MotivoFila, cpfNaoVerificado?: string) {
  const { rowCount } = await tx.query(
    `UPDATE atendimento.conversas SET modo = 'fila', motivo_fila = $2, na_fila_desde = now(),
       cpf_nao_verificado = $3, pendente_desde = NULL, processar_em = NULL, lease_token = NULL, lease_ate = NULL
     WHERE id = $1 AND modo IN ('identificacao', 'bot')`, [conversaId, motivo, cpfNaoVerificado ?? null])
  if (!rowCount) return false
  await tx.query('UPDATE atendimento.mensagens SET processada_em = now() WHERE conversa_id = $1 AND processada_em IS NULL', [conversaId])
  await publicar(tx, conversaId, 'sistema', `${AVISO_FILA[motivo]} Você pode continuar escrevendo aqui enquanto espera.`)
  return true
}

export function encerrarPeloAssociado(pool: pg.Pool, conversaId: string) {
  return emTransacao(pool, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE atendimento.conversas SET modo = 'encerrada', ultima_atividade = now(),
         pendente_desde = NULL, processar_em = NULL, lease_token = NULL, lease_ate = NULL
       WHERE id = $1 AND modo <> 'encerrada'`, [conversaId])
    if (rowCount) await publicar(tx, conversaId, 'sistema', 'Conversa encerrada. Obrigado pelo contato!')
  })
}
