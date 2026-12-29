import type pg from 'pg'

export interface Prazos { conversasDias: number; comprovantesDias: number }
const LOTE = 500

/**
 * Apaga dados pessoais fora do prazo. Mensagens, imagens e medidas de uso somem junto com a
 * conversa. O acordo registrado fica, sem o texto da conversa, porque e o que impede um segundo.
 */
export async function apagarAntigos(pool: pg.Pool, prazos: Prazos) {
  /** Em lotes, para nao travar a tabela por muito tempo. */
  const repetir = async (sql: string, valores: unknown[]) => {
    for (let total = 0; ;) {
      const n = (await pool.query(sql, valores)).rowCount ?? 0
      total += n
      if (n < LOTE) return total
    }
  }
  const antes = (coluna: string, n = 1) => `${coluna} < now() - $${n} * interval '1 day'`

  const conversas = await repetir(
    `DELETE FROM atendimento.conversas WHERE id IN (
       SELECT c.id FROM atendimento.conversas c
       WHERE ${antes('c.ultima_atividade')}
         AND NOT EXISTS (SELECT 1 FROM atendimento.mensagens m WHERE m.conversa_id = c.id AND NOT ${antes('m.criada_em')})
         -- Um acordo sem confirmacao ainda precisa do atendente, que chega a ele pela conversa.
         AND NOT EXISTS (SELECT 1 FROM atendimento.acordos a WHERE a.conversa_id = c.id AND a.estado IN ('enviando', 'incerto'))
       LIMIT ${LOTE} FOR UPDATE SKIP LOCKED)`, [prazos.conversasDias])

  // A imagem tem prazo menor: mostra dados bancarios e so serve ate o pagamento compensar.
  const comprovantes = await repetir(
    `WITH apagados AS (
       DELETE FROM atendimento.comprovantes WHERE id IN (
         SELECT id FROM atendimento.comprovantes WHERE ${antes('criado_em')} LIMIT ${LOTE} FOR UPDATE SKIP LOCKED)
       RETURNING id, conversa_id)
     UPDATE atendimento.mensagens m SET anexo = NULL, texto = '[imagem apagada pelo prazo de guarda]'
     FROM apagados a WHERE m.conversa_id = a.conversa_id AND m.anexo->>'comprovante_id' = a.id::text`, [prazos.comprovantesDias])

  await pool.query(`DELETE FROM atendimento.documentos WHERE ${antes('criado_em')}`, [prazos.conversasDias])
  await pool.query(`DELETE FROM atendimento.acordos WHERE estado IN ('proposta', 'expirado', 'recusado') AND ${antes('criado_em')}`, [prazos.conversasDias])
  // Mesmo prazo em que identidade/servico.ts esquece os bloqueios anteriores de um CPF.
  await pool.query("DELETE FROM atendimento.erros_cpf WHERE atualizado_em < now() - interval '30 days'")
  await pool.query('DELETE FROM atendimento.sessoes_painel WHERE expira_em < now()')
  return { conversas, comprovantes }
}
