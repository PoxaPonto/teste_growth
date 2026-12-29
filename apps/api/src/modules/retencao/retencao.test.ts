import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { criarBancoDeTeste } from '../../db/banco-de-teste.ts'
import { apagarAntigos } from './servico.ts'

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
before(async () => { banco = await criarBancoDeTeste() })
after(() => banco.remover())

const PRAZOS = { conversasDias: 90, comprovantesDias: 30 }
const conta = async (tabela: string) => (await banco.pool.query(`SELECT count(*)::int AS n FROM atendimento.${tabela}`)).rows[0].n as number

async function conversa(diasAtras: number, modo = 'encerrada', mensagemHa = diasAtras) {
  const { rows: [c] } = await banco.pool.query(
    `INSERT INTO atendimento.conversas (token_hash, modo, associado_id, associado_nome, verificada_em, ultima_atividade)
     VALUES (gen_random_uuid()::text::bytea, $2, 2, 'Joana', now(), now() - $1 * interval '1 day') RETURNING id`, [diasAtras, modo])
  const { rows: [k] } = await banco.pool.query(
    "INSERT INTO atendimento.comprovantes (conversa_id, tipo, dados, criado_em) VALUES ($1, 'image/png', '\\x00', now() - $2 * interval '1 day') RETURNING id", [c.id, mensagemHa])
  await banco.pool.query(
    "INSERT INTO atendimento.mensagens (conversa_id, autor, texto, anexo, criada_em) VALUES ($1, 'associado', '[imagem enviada]', $3, now() - $2 * interval '1 day')",
    [c.id, mensagemHa, JSON.stringify({ tipo: 'comprovante', comprovante_id: k.id })])
  return c.id as string
}
const acordo = (conversaId: string, associado: number, estado: string) => banco.pool.query(
  `INSERT INTO atendimento.acordos (associado_id, boletos, total, entrada, parcelas, calculado_em, estado, erp_acordo_id, conversa_id, criado_em)
   VALUES ($1, '{1}', 100, 30, '{70}', now(), $2, CASE WHEN $2 = 'criado' THEN 1 END, $3, now() - interval '100 days')`, [associado, estado, conversaId])

test('apaga o que passou do prazo e guarda o resto', async () => {
  const antiga = await conversa(100)
  await acordo(antiga, 2, 'criado')
  await acordo(antiga, 2, 'expirado')
  const comPendencia = await conversa(100)
  await acordo(comPendencia, 3, 'incerto')
  // Na fila, `ultima_atividade` para; o que vale e a ultima mensagem.
  const filaRecente = await conversa(100, 'fila', 1)
  const media = await conversa(40)
  await banco.pool.query("INSERT INTO atendimento.erros_cpf (cpf_hash, erros, atualizado_em) VALUES ('\\x01', 3, now() - interval '31 days'), ('\\x02', 3, now())")

  // 1 imagem vai junto com a conversa antiga; as da pendente e da media passaram dos 30 dias.
  assert.deepEqual(await apagarAntigos(banco.pool, PRAZOS), { conversas: 1, comprovantes: 2 })
  const { rows } = await banco.pool.query('SELECT id FROM atendimento.conversas')
  assert.deepEqual(new Set(rows.map((r) => r.id)), new Set([comPendencia, filaRecente, media]))
  const { rows: [m] } = await banco.pool.query('SELECT texto, anexo FROM atendimento.mensagens WHERE conversa_id = $1', [media])
  assert.deepEqual(m, { texto: '[imagem apagada pelo prazo de guarda]', anexo: null })
  assert.equal(await conta('comprovantes'), 1)
  assert.equal(await conta('mensagens'), 3)
  const { rows: acordos } = await banco.pool.query('SELECT estado, conversa_id FROM atendimento.acordos ORDER BY estado')
  assert.deepEqual(acordos, [{ estado: 'criado', conversa_id: null }, { estado: 'incerto', conversa_id: comPendencia }])
  assert.equal(await conta('erros_cpf'), 1)
  assert.deepEqual(await apagarAntigos(banco.pool, PRAZOS), { conversas: 0, comprovantes: 0 })
})

test('mais de um lote', async () => {
  await banco.pool.query(`INSERT INTO atendimento.conversas (token_hash, modo, ultima_atividade)
    SELECT gen_random_uuid()::text::bytea, 'encerrada', now() - interval '200 days' FROM generate_series(1, 1200)`)
  assert.equal((await apagarAntigos(banco.pool, PRAZOS)).conversas, 1200)
})
