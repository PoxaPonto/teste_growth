import type { FastifyReply } from 'fastify'
import type pg from 'pg'
import { receberMensagem, type ResultadoEnvio } from '../mensagens/servico.ts'

export const TAMANHO_MAXIMO = 5 * 1024 * 1024
export const TIPOS_ACEITOS = ['image/png', 'image/jpeg', 'image/webp']
const MAXIMO_POR_CONVERSA = 5
/** Desfaz a transacao: a imagem recusada nao vira mensagem. */
class LimiteDeImagens extends Error {}

/** Descobre o tipo pelo conteudo. O que o navegador declara nao conta. */
export function tipoDaImagem(dados: Buffer) {
  if (dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (dados.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (dados.toString('latin1', 0, 4) === 'RIFF' && dados.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export async function receberComprovante(pool: pg.Pool, conversaId: string, clienteId: string, dados: Buffer):
Promise<ResultadoEnvio | { ok: false; motivo: 'imagem_invalida' | 'muitos_comprovantes' }> {
  const tipo = tipoDaImagem(dados)
  if (!tipo) return { ok: false, motivo: 'imagem_invalida' }
  return receberMensagem(pool, conversaId, clienteId, '[imagem enviada]', async (tx) => {
    // A conversa esta travada aqui, entao imagens enviadas juntas sao contadas uma a uma.
    const { rows: [n] } = await tx.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM atendimento.comprovantes WHERE conversa_id = $1', [conversaId])
    if (n!.n >= MAXIMO_POR_CONVERSA) throw new LimiteDeImagens()
    const { rows } = await tx.query<{ id: string }>(
      'INSERT INTO atendimento.comprovantes (conversa_id, tipo, dados) VALUES ($1, $2, $3) RETURNING id', [conversaId, tipo, dados])
    return { tipo: 'comprovante' as const, comprovante_id: rows[0]!.id }
  }).catch((erro: unknown) => {
    if (erro instanceof LimiteDeImagens) return { ok: false, motivo: 'muitos_comprovantes' } as const
    throw erro
  })
}

interface Comprovante { tipo: string; dados: Buffer }

/** `db` ja vem com o papel de quem pede, chat ou atendente. */
export const buscarComprovante = async (db: pg.PoolClient, conversaId: string, id: string) =>
  (await db.query<Comprovante>('SELECT tipo, dados FROM atendimento.comprovantes WHERE id = $1 AND conversa_id = $2', [id, conversaId])).rows[0]

/** Entrega a imagem sem deixar o navegador interpreta-la como outra coisa. */
export function enviarComprovante(c: Comprovante | undefined, resposta: FastifyReply) {
  if (!c) return resposta.code(404).send({ erro: 'nao_encontrado' })
  return resposta.type(c.tipo).headers({
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
  }).send(c.dados)
}
