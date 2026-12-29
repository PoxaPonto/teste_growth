import { createHash, randomBytes } from 'node:crypto'
import type pg from 'pg'
import { emTransacao } from '../../db/transacao.ts'

export type Banco = pg.Pool | pg.PoolClient
export type Modo = 'identificacao' | 'bot' | 'fila' | 'humano' | 'encerrada'
export type Autor = 'associado' | 'bot' | 'atendente' | 'sistema'
export type MotivoFila =
  | 'verificacao_bloqueada' | 'demora' | 'falha_tecnica' | 'acordo_incerto' | 'atraso_acima_do_limite' | 'conversa_longa'
  | 'pedido_do_associado' | 'desconto_ou_excecao' | 'contestacao_de_valor' | 'reclamacao' | 'sinistro' | 'comprovante'
  | 'terceiro' | 'outro_assunto'

export interface Conversa {
  id: string
  modo: Modo
  associado_id: number | null
  associado_nome: string | null
  digitando: boolean
  /** Lugar na fila, a partir de 1. */
  posicao: number | null
  /** O que falta para confirmar a identidade. */
  falta: 'cpf' | 'nascimento' | null
}

/** Cartao mostrado no chat. Valores em centavos. */
export type Anexo =
  | { tipo: 'boleto'; documento_id: string; placa: string; competencia: string; valor: number; vencimento: string; linha_digitavel: string; sem_encargos: boolean }
  | { tipo: 'proposta'; acordo_id: string; total: number; entrada: number; parcelas: number[] }
  | { tipo: 'comprovante'; comprovante_id: string }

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
       (modo = 'bot' AND processar_em IS NOT NULL)
         OR (modo = 'identificacao' AND coalesce(verificando_desde > now() - interval '30 seconds', false)) AS digitando,
       CASE WHEN modo = 'identificacao' THEN CASE WHEN cpf_informado IS NULL THEN 'cpf' ELSE 'nascimento' END END AS falta,
       CASE WHEN modo = 'fila' THEN (
         SELECT count(*)::int FROM atendimento.conversas f
         WHERE f.modo = 'fila' AND f.na_fila_desde <= c.na_fila_desde) END AS posicao
     FROM atendimento.conversas c
     WHERE token_hash = $1 AND (modo IN ('fila', 'humano') OR ultima_atividade > now() - interval '30 minutes')`,
    [hashToken(token)])
  return rows[0] ?? null
}

export async function publicar(db: Banco, conversaId: string, autor: Autor, texto: string, anexo?: Anexo, identificacao = false) {
  await db.query(
    'INSERT INTO atendimento.mensagens (conversa_id, autor, texto, anexo, identificacao, processada_em) VALUES ($1, $2, $3, $4, $5, now())',
    [conversaId, autor, texto, anexo ? JSON.stringify(anexo) : null, identificacao])
}

const AVISO_FILA: Record<MotivoFila, string> = {
  verificacao_bloqueada: 'Não consegui confirmar seus dados. Por segurança, passei você para um atendente.',
  demora: 'A consulta demorou mais do que deveria. Passei você para um atendente.',
  falha_tecnica: 'Tive um problema e não consegui concluir seu pedido. Passei você para um atendente.',
  acordo_incerto: 'Não recebi a confirmação do acordo. Ele pode ter sido registrado, então não faça outro. Passei você para um atendente conferir.',
  atraso_acima_do_limite: 'Com mais de 90 dias de atraso, o acordo precisa ser analisado por uma pessoa. Passei você para um atendente.',
  conversa_longa: 'Para resolver melhor o seu caso, passei você para um atendente.',
  pedido_do_associado: 'Certo, passei você para um atendente.',
  desconto_ou_excecao: 'Não posso tratar de condições especiais por aqui. Passei você para um atendente.',
  contestacao_de_valor: 'Vou deixar essa conferência com uma pessoa. Passei você para um atendente.',
  reclamacao: 'Sinto muito pelo transtorno. Passei você para um atendente resolver isso.',
  sinistro: 'Se alguém se feriu, ligue primeiro para o 192. Comunique o ocorrido em até 48 horas pelo 0800 da associação, que funciona 24 horas. A cobertura é analisada pela equipe de eventos. Também passei você para um atendente.',
  comprovante: 'Não consigo dar baixa pelo comprovante. Passei você para um atendente conferir o pagamento.',
  terceiro: 'Só posso tratar destes dados com o titular. Passei você para um atendente.',
  outro_assunto: 'Esse assunto eu não consigo resolver por aqui. Passei você para um atendente.',
}

/** Coloca a conversa na fila humana e silencia o bot. Chamar dentro de uma transacao. */
export async function transferirParaHumano(tx: pg.PoolClient, conversaId: string, motivo: MotivoFila, cpfNaoVerificado?: string) {
  const { rowCount } = await tx.query(
    `UPDATE atendimento.conversas SET modo = 'fila', motivo_fila = $2, na_fila_desde = now(),
       cpf_nao_verificado = $3, cpf_informado = NULL, verificando_desde = NULL, pendente_desde = NULL, processar_em = NULL, lease_token = NULL, lease_ate = NULL
     WHERE id = $1 AND modo IN ('identificacao', 'bot')`, [conversaId, motivo, cpfNaoVerificado ?? null])
  if (!rowCount) return false
  await tx.query('UPDATE atendimento.mensagens SET processada_em = now() WHERE conversa_id = $1 AND processada_em IS NULL', [conversaId])
  await publicar(tx, conversaId, 'sistema', `${AVISO_FILA[motivo]} Você pode continuar escrevendo aqui enquanto espera.`)
  return true
}

export const encerrarConversa = (pool: pg.Pool, conversaId: string, aviso: string) =>
  emTransacao(pool, (tx) => encerrarNaTransacao(tx, conversaId, aviso))

export async function encerrarNaTransacao(tx: pg.PoolClient, conversaId: string, aviso: string) {
  const { rowCount } = await tx.query(
    `UPDATE atendimento.conversas SET modo = 'encerrada', ultima_atividade = now(), cpf_informado = NULL, verificando_desde = NULL,
       pendente_desde = NULL, processar_em = NULL, lease_token = NULL, lease_ate = NULL
     WHERE id = $1 AND modo <> 'encerrada'`, [conversaId])
  if (rowCount) await publicar(tx, conversaId, 'sistema', aviso)
  return rowCount === 1
}
