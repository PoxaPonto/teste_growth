import type pg from 'pg'
import { comoAtendente } from '../../db/papeis.ts'
import { encerrarNaTransacao, publicar, type Modo } from '../conversas/repositorio.ts'
import { listarMensagens } from '../mensagens/servico.ts'

interface Detalhe {
  id: string; modo: Modo; motivo_fila: string | null; na_fila_desde: Date | null; associado_id: number | null
  associado_nome: string | null; verificada_em: Date | null; cpf_nao_verificado: string | null
  veiculos: { placa: string; modelo: string }[]
}

export function criarServicoAtendimento(pool: pg.Pool) {
  /** So conversas que passaram para humano: as que estao com o bot nao aparecem. */
  const VISIVEL = "motivo_fila IS NOT NULL AND modo IN ('fila', 'humano', 'encerrada')"

  async function buscar(tx: pg.PoolClient, id: string) {
    const { rows } = await tx.query<Detalhe>(
      `SELECT id, modo, motivo_fila, na_fila_desde, associado_id, associado_nome, verificada_em, cpf_nao_verificado, veiculos
       FROM atendimento.conversas WHERE id = $1 AND ${VISIVEL}`, [id])
    return rows[0] ?? null
  }

  return {
    detalhe: (id: string) => comoAtendente(pool, (tx) => buscar(tx, id)),

    listar: () => comoAtendente(pool, async (tx) => {
      const { rows } = await tx.query(
        `SELECT c.id, c.modo, c.motivo_fila AS motivo, c.na_fila_desde, c.associado_nome AS nome,
           c.verificada_em IS NOT NULL AS verificada, m.texto AS ultima_mensagem, s.sem_resposta, s.ultima_do_associado
         FROM atendimento.conversas c
         LEFT JOIN LATERAL (
           SELECT texto, autor FROM atendimento.mensagens
           WHERE conversa_id = c.id AND autor <> 'sistema' ORDER BY id DESC LIMIT 1) m ON true
         -- O que o associado escreveu desde a ultima resposta de um atendente.
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE criada_em > c.na_fila_desde)::int AS sem_resposta, coalesce(max(id), 0) AS ultima_do_associado
           FROM atendimento.mensagens
           WHERE conversa_id = c.id AND autor = 'associado' AND id > coalesce((
             SELECT max(id) FROM atendimento.mensagens WHERE conversa_id = c.id AND autor = 'atendente'), 0)) s
         WHERE c.modo IN ('fila', 'humano')
         -- Acidente primeiro; depois, quem espera ha mais tempo.
         ORDER BY c.modo = 'humano', c.motivo_fila = 'sinistro' DESC, c.na_fila_desde
         LIMIT 100`)
      return rows
    }),

    /** Tudo o que o atendente precisa para nao perguntar de novo. */
    abrir: (id: string) => comoAtendente(pool, async (tx) => {
      const c = await buscar(tx, id)
      if (!c) return null
      const { rows: acordos } = c.associado_id ? await tx.query(
        `SELECT id, estado, total, entrada, parcelas, erp_acordo_id, criado_em FROM atendimento.acordos
         WHERE associado_id = $1 AND estado <> 'expirado' ORDER BY criado_em DESC LIMIT 5`, [c.associado_id]) : { rows: [] }
      return {
        id: c.id, modo: c.modo, motivo: c.motivo_fila, na_fila_desde: c.na_fila_desde, nome: c.associado_nome,
        verificada: c.verificada_em !== null, cpf_nao_verificado: c.cpf_nao_verificado, veiculos: c.veiculos,
        acordos, mensagens: await listarMensagens(tx, id),
      }
    }),

    /** Dois atendentes clicando juntos: so um assume. */
    assumir: (id: string) => comoAtendente(pool, async (tx) => {
      const { rowCount } = await tx.query("UPDATE atendimento.conversas SET modo = 'humano' WHERE id = $1 AND modo = 'fila'", [id])
      if (rowCount) await publicar(tx, id, 'sistema', 'Um atendente entrou na conversa.')
      return rowCount === 1
    }),

    responder: (id: string, clienteId: string, texto: string) => comoAtendente(pool, async (tx) => {
      const { rows } = await tx.query<{ modo: Modo }>('SELECT modo FROM atendimento.conversas WHERE id = $1 FOR UPDATE', [id])
      if (rows[0]?.modo !== 'humano') return false
      await tx.query(
        `INSERT INTO atendimento.mensagens (conversa_id, autor, texto, cliente_id, processada_em)
         VALUES ($1, 'atendente', $2, $3, now()) ON CONFLICT (conversa_id, cliente_id) DO NOTHING`, [id, texto, clienteId])
      return true
    }),

    encerrar: (id: string) => comoAtendente(pool, async (tx) => (await buscar(tx, id))?.modo === 'humano'
      && encerrarNaTransacao(tx, id, 'O atendente encerrou a conversa. Obrigado pelo contato!')),

    /** Depois de conferir no ERP, o atendente diz se o acordo incerto existe. */
    resolverAcordo: (conversaId: string, acordoId: string, erpAcordoId: number | null) => comoAtendente(pool, async (tx) => {
      const c = await buscar(tx, conversaId)
      if (c?.modo !== 'humano' || !c.associado_id) return false
      const { rowCount } = await tx.query(
        `UPDATE atendimento.acordos SET estado = CASE WHEN $3::int IS NULL THEN 'recusado' ELSE 'criado' END,
           erp_acordo_id = $3, atualizado_em = now()
         WHERE id = $1 AND associado_id = $2 AND estado = 'incerto'`, [acordoId, c.associado_id, erpAcordoId])
      return rowCount === 1
    }),
  }
}
export type ServicoAtendimento = ReturnType<typeof criarServicoAtendimento>
