import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { criarBancoDeTeste } from '../../db/banco-de-teste.ts'
import { ErroErp, type ClienteErp, type PedidoAcordo, type ResultadoAcordo } from '../../erp/cliente.ts'
import { hoje } from '../../lib/datas.ts'
import { criarServicoAcordos } from '../acordos/servico.ts'
import { criarConversa } from '../conversas/repositorio.ts'
import { listarMensagens } from '../mensagens/servico.ts'
import { criarServicoCobranca } from './servico.ts'

const dia = (atraso: number) => new Date(Date.parse(`${hoje()}T00:00:00Z`) - atraso * 86_400_000).toISOString().slice(0, 10)
const boleto = (id: number, atraso: number, valor = 18990) =>
  ({ id, competencia: dia(atraso).slice(0, 7), vencimento: dia(atraso), valor_original: valor, placa: 'BRA2E19', status: 'aberto' as const })

let abertos: ReturnType<typeof boleto>[]
let posts: PedidoAcordo[]
let vias: number
let valores: number
let falhaNoValor: number | null
let descartado: string | null
let versao: string
let linha: string
let respostaAcordo: ResultadoAcordo
const erp: ClienteErp = {
  buscarAssociado: async () => null,
  boletosAbertos: async (associado) => (associado === 2 ? abertos : []),
  todosBoletos: async (associado) => (associado === 2 ? abertos : []),
  async valorAtualizado(id) {
    valores++
    if (id === falhaNoValor) throw new ErroErp('fora')
    const b = abertos.find((x) => x.id === id)
    return b ? { valor_original: b.valor_original, multa: 380, juros: 120, total: b.valor_original + 500, calculado_em: '' } : null
  },
  pagamentos: async () => [],
  async segundaVia(id) {
    vias++
    return { linha_digitavel: linha, url_pdf: `http://erp/documentos/${id}${versao}.pdf`, novo_vencimento: dia(-3) }
  },
  async criarAcordo(p) { posts.push(p); await new Promise((ok) => setTimeout(ok, 50)); return respostaAcordo },
  baixarPdf: async (url) => (url === descartado ? null : Buffer.from('%PDF-1')),
}

let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
let cobranca: ReturnType<typeof criarServicoCobranca>
let acordos: ReturnType<typeof criarServicoAcordos>
before(async () => {
  banco = await criarBancoDeTeste()
  cobranca = criarServicoCobranca(banco.pool, erp)
  acordos = criarServicoAcordos(banco.pool, erp, cobranca)
})
after(() => banco?.remover())
beforeEach(async () => {
  abertos = [boleto(1, 80), boleto(2, 50), boleto(3, 20)]
  posts = []; vias = 0; valores = 0; falhaNoValor = null
  descartado = null; versao = ''; linha = '00090.00001 00000.000000 00000.000083 3 16770000018990'
  respostaAcordo = { situacao: 'criado', acordo: { acordo_id: 77, parcelas: [{ numero: 1, valor: 20000, vencimento: '2027-01-28' }] } }
  await banco.dono.query('TRUNCATE atendimento.conversas, atendimento.acordos, atendimento.documentos CASCADE')
})
const verificada = async () => {
  const { id } = await criarConversa(banco.pool)
  await banco.pool.query("UPDATE atendimento.conversas SET modo = 'bot', associado_id = 2, associado_nome = 'Joana', verificada_em = now() WHERE id = $1", [id])
  return id
}
const propor = async (conversa: string) => {
  const r = await acordos.propor(conversa, 2, 3)
  assert.ok(r.ok)
  return r.anexo.acordo_id
}
const estado = async (id: string) => (await banco.pool.query('SELECT estado FROM atendimento.acordos WHERE id = $1', [id])).rows[0].estado

test('divida soma os valores do ERP e so consulta encargos do que venceu', async () => {
  abertos = [boleto(1, 20), boleto(2, 0), boleto(3, -7)]
  const d = await cobranca.consultarDivida(2)
  assert.equal(d.totalVencido, 19490)
  assert.equal(d.totalAVencer, 37980)
  assert.equal(valores, 1)
})

test('divida adiantada serve uma vez; se o adiantamento falhar, consulta de novo', async () => {
  cobranca.prepararDivida(2)
  await cobranca.consultarDivida(2)
  assert.equal(valores, 3)
  await cobranca.consultarDivida(2)
  assert.equal(valores, 6)
  falhaNoValor = 1
  cobranca.prepararDivida(2)
  await new Promise((ok) => setTimeout(ok, 20))
  falhaNoValor = null
  assert.equal((await cobranca.consultarDivida(2)).itens.length, 3)
})

test('se um valor falhar, nao devolve total parcial', async () => {
  falhaNoValor = 2
  await assert.rejects(cobranca.consultarDivida(2), ErroErp)
})

test('segunda via: recusa boleto alheio, reaproveita a via e avisa que faltam encargos', async () => {
  assert.equal(await cobranca.emitirSegundaVia(99, 1), null)
  assert.equal(await cobranca.emitirSegundaVia(2, 555), null)
  assert.equal(vias, 0)
  const a = await cobranca.emitirSegundaVia(2, 1)
  const b = await cobranca.emitirSegundaVia(2, 1)
  assert.deepEqual(a, b)
  assert.equal(vias, 1)
  assert.ok(a?.tipo === 'boleto' && a.sem_encargos && a.valor === 18990)
})

test('PDF so para o dono', async () => {
  const a = await cobranca.emitirSegundaVia(2, 1)
  assert.ok(a?.tipo === 'boleto')
  assert.equal(await cobranca.baixarDocumento(await verificada(), 99, a.documento_id), null)
  assert.ok(await cobranca.baixarDocumento(await verificada(), 2, a.documento_id))
})

test('propor nao chama o ERP; confirmar envia uma vez, com os valores congelados', async () => {
  const c = await verificada()
  const id = await propor(c)
  assert.equal(posts.length, 0)
  assert.deepEqual(await acordos.confirmar(id, c, 2), { resultado: 'criado' })
  // 3 x 194,90 = 584,70; 30% = 175,41.
  assert.deepEqual(posts, [{ associadoId: 2, boletos: [1, 2, 3], parcelas: 3, entrada: 17541 }])
  assert.match((await listarMensagens(banco.pool, c)).at(-1)!.texto, /Acordo nº 77/)
  const nova = await acordos.propor(c, 2, 2)
  assert.deepEqual(nova, { ok: false, motivo: 'acordo_em_andamento' })
})

test('cinco cliques ao mesmo tempo e um depois: um unico POST', async () => {
  const c = await verificada()
  const id = await propor(c)
  const r = await Promise.all(Array.from({ length: 5 }, () => acordos.confirmar(id, c, 2)))
  // Os cliques extras recebem o andamento ou o resultado final, nunca geram outro envio.
  assert.ok(r.every((x) => x?.resultado === 'criado' || x?.resultado === 'processando'))
  assert.equal(posts.length, 1)
  assert.deepEqual(await acordos.confirmar(id, c, 2), { resultado: 'criado' })
  assert.equal(posts.length, 1)
})

test('ERP sem resposta: incerto, humano e nenhum reenvio', async () => {
  respostaAcordo = { situacao: 'incerto' }
  const c = await verificada()
  const id = await propor(c)
  assert.deepEqual(await acordos.confirmar(id, c, 2), { resultado: 'incerto' })
  assert.deepEqual(await acordos.confirmar(id, c, 2), { resultado: 'incerto' })
  assert.equal(posts.length, 1)
  const { rows } = await banco.pool.query('SELECT modo, motivo_fila FROM atendimento.conversas WHERE id = $1', [c])
  assert.deepEqual(rows[0], { modo: 'fila', motivo_fila: 'acordo_incerto' })
})

test('nao confirma proposta antiga, substituida, recusada ou de outra conversa', async () => {
  const c = await verificada()
  const velha = await propor(c)
  const atual = await propor(c)
  assert.deepEqual(await acordos.confirmar(velha, c, 2), { resultado: 'expirado' })
  assert.equal(await acordos.confirmar(atual, await verificada(), 2), null)
  await banco.pool.query("UPDATE atendimento.acordos SET calculado_em = '2020-01-01' WHERE id = $1", [atual])
  assert.deepEqual(await acordos.confirmar(atual, c, 2), { resultado: 'expirado' })
  const recusada = await propor(c)
  assert.equal(await acordos.recusar(recusada, c), true)
  assert.deepEqual(await acordos.confirmar(recusada, c, 2), { resultado: 'expirado' })
  assert.equal(await acordos.confirmar(randomUUID(), c, 2), null)
  assert.equal(posts.length, 0)
})

test('mais de 90 dias e 6x nao geram proposta', async () => {
  const c = await verificada()
  assert.deepEqual(await acordos.propor(c, 2, 6), { ok: false, motivo: 'parcelas_invalidas' })
  abertos = [boleto(1, 91)]
  assert.deepEqual(await acordos.propor(c, 2, 1), { ok: false, motivo: 'atraso_acima_do_limite' })
})

test('processo caiu durante o envio: vira incerto ao reiniciar, sem reenviar', async () => {
  const c = await verificada()
  const id = await propor(c)
  await banco.pool.query("UPDATE atendimento.acordos SET estado = 'enviando', atualizado_em = now() WHERE id = $1", [id])
  // Recente: outro processo ainda pode estar enviando.
  assert.equal(await acordos.recuperarInterrompidos(), 0)
  await banco.pool.query("UPDATE atendimento.acordos SET atualizado_em = now() - interval '1 minute' WHERE id = $1", [id])
  assert.equal(await acordos.recuperarInterrompidos(), 1)
  assert.equal(await estado(id), 'incerto')
  assert.equal(posts.length, 0)
})

test('ERP descartou o PDF: troca por outra via igual; se mudou, nao entrega e a proxima e nova', async () => {
  const a = (await cobranca.emitirSegundaVia(2, 1))!
  descartado = 'http://erp/documentos/1.pdf'
  versao = 'b'
  assert.ok(await cobranca.baixarDocumento(await verificada(), 2, a.documento_id))
  assert.equal(vias, 2)
  descartado = 'http://erp/documentos/1b.pdf'
  versao = 'c'
  linha = '00090.00001 00000.000000 00000.000083 3 16770000099990'
  assert.equal(await cobranca.baixarDocumento(await verificada(), 2, a.documento_id), null)
  const nova = (await cobranca.emitirSegundaVia(2, 1))!
  assert.notEqual(nova.documento_id, a.documento_id)
  assert.equal(nova.valor, 99990)
})
