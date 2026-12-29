import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { criarBancoDeTeste } from '../../db/banco-de-teste.ts'
import { ErroErp, type Associado } from '../../erp/cliente.ts'
import { criarConversa } from '../conversas/repositorio.ts'
import { cpfValido, limparCpf } from './cpf.ts'
import { criarServicoIdentidade } from './servico.ts'

const JOANA: Associado = { id: 2, nome: 'Joana Ribeiro', cpf: '98765432100', data_nascimento: '1990-09-02', veiculos: [] }
let banco: Awaited<ReturnType<typeof criarBancoDeTeste>>
let chamadas = 0
let falhar = false
let servico: ReturnType<typeof criarServicoIdentidade>

before(async () => {
  banco = await criarBancoDeTeste()
  servico = criarServicoIdentidade(banco.pool, {
    async buscarAssociado(cpf) {
      chamadas++
      await new Promise((ok) => setTimeout(ok, 20))
      if (falhar) throw new ErroErp('fora')
      return cpf === JOANA.cpf ? JOANA : null
    },
  }, 'ab'.repeat(32))
})
after(() => banco?.remover())
beforeEach(async () => {
  chamadas = 0
  falhar = false
  await banco.dono.query('TRUNCATE atendimento.conversas, atendimento.erros_cpf CASCADE')
})

const nova = async () => (await criarConversa(banco.pool)).id
const tentar = (conversaId: string, nascimento: string, cpf = JOANA.cpf, tentativaId: string = randomUUID()) =>
  servico.verificar({ conversaId, tentativaId, cpf, nascimento })
const conversa = async (id: string) =>
  (await banco.pool.query('SELECT * FROM atendimento.conversas WHERE id = $1', [id])).rows[0]
const ERRADA = '1980-01-01'

test('CPF: aceita com mascara e recusa digito errado e repetidos', () => {
  assert.equal(cpfValido(limparCpf('123.456.789-09')), true)
  for (const c of ['55566677788', '11111111111', '123', '']) assert.equal(cpfValido(c), false)
})

test('dados certos liberam o bot e cumprimentam pelo nome', async () => {
  const id = await nova()
  assert.deepEqual(await tentar(id, '1990-09-02'), { resultado: 'verificado', nome: 'Joana Ribeiro', associadoId: 2 })
  const c = await conversa(id)
  assert.equal(c.modo, 'bot')
  assert.equal(c.associado_id, 2)
  assert.equal(c.erros_identidade, 0)
  const { rows } = await banco.pool.query('SELECT texto FROM atendimento.mensagens WHERE conversa_id = $1', [id])
  assert.match(rows[0].texto, /^Olá, Joana!/)
})

test('CPF inexistente e data errada recebem a mesma resposta', async () => {
  const a = await tentar(await nova(), ERRADA)
  const b = await tentar(await nova(), ERRADA, '12345678909')
  assert.deepEqual(a, { resultado: 'nao_confere', tentativas_restantes: 2 })
  assert.deepEqual(a, b)
})

test('terceiro erro manda para um atendente, sem associado vinculado', async () => {
  const id = await nova()
  await tentar(id, ERRADA)
  await tentar(id, ERRADA)
  assert.deepEqual(await tentar(id, ERRADA), { resultado: 'bloqueado' })
  const c = await conversa(id)
  assert.equal(c.modo, 'fila')
  assert.equal(c.motivo_fila, 'verificacao_bloqueada')
  assert.equal(c.associado_id, null)
  assert.equal(c.cpf_nao_verificado, JOANA.cpf)
  // Acertar depois nao desfaz o bloqueio.
  assert.deepEqual(await tentar(id, '1990-09-02'), { resultado: 'bloqueado' })
})

test('trocar de CPF ou de conversa nao zera os erros', async () => {
  const uma = await nova()
  await tentar(uma, ERRADA, '12345678909')
  await tentar(uma, ERRADA, '11122233396')
  assert.equal((await tentar(uma, ERRADA)).resultado, 'bloqueado')
  await tentar(await nova(), ERRADA)
  await tentar(await nova(), ERRADA)
  assert.equal((await tentar(await nova(), '1990-09-02')).resultado, 'bloqueado')
})

/** Faz de conta que o tempo passou. */
const passar = (tempo: string) => banco.pool.query(
  'UPDATE atendimento.erros_cpf SET atualizado_em = atualizado_em - $1::interval, bloqueado_ate = bloqueado_ate - $1::interval', [tempo])
const errarTresVezes = async () => { for (let i = 0; i < 3; i++) await tentar(await nova(), ERRADA) }
const certa = async () => (await tentar(await nova(), '1990-09-02')).resultado

test('o bloqueio do CPF acaba depois de 15 minutos', async () => {
  await errarTresVezes()
  await passar('14 minutes')
  assert.equal(await certa(), 'bloqueado')
  await passar('2 minutes')
  assert.equal(await certa(), 'verificado')
})

test('cada novo bloqueio do mesmo CPF dura mais: 15 minutos, 1 hora, 24 horas', async () => {
  for (const [quase, resto] of [['14 minutes', '2 minutes'], ['59 minutes', '2 minutes'], ['23 hours', '2 hours'], ['23 hours', '2 hours']] as const) {
    await errarTresVezes()
    await passar(quase)
    assert.equal(await certa(), 'bloqueado')
    await passar(resto)
  }
  // Tentar durante o bloqueio nao o prolonga, e acertar limpa o historico.
  assert.equal(await certa(), 'verificado')
  assert.equal((await banco.pool.query('SELECT 1 FROM atendimento.erros_cpf')).rowCount, 0)
})

test('errar duas vezes e esperar nao escapa do bloqueio', async () => {
  await tentar(await nova(), ERRADA)
  await tentar(await nova(), ERRADA)
  await passar('1 hour')
  assert.equal((await tentar(await nova(), ERRADA)).resultado, 'bloqueado')
})

test('tentativas simultaneas comecam um bloqueio so', async () => {
  const ids = await Promise.all(Array.from({ length: 10 }, nova))
  await Promise.all(ids.map((id) => tentar(id, ERRADA)))
  assert.equal((await banco.pool.query('SELECT bloqueios FROM atendimento.erros_cpf')).rows[0].bloqueios, 1)
})

test('reenvio da mesma tentativa conta uma vez, junto ou depois', async () => {
  const id = await nova()
  const t = randomUUID()
  const [a, b] = await Promise.all([tentar(id, ERRADA, JOANA.cpf, t), tentar(id, ERRADA, JOANA.cpf, t)])
  const c = await tentar(id, ERRADA, JOANA.cpf, t)
  assert.deepEqual([a, b, c], Array(3).fill({ resultado: 'nao_confere', tentativas_restantes: 2 }))
  assert.equal(chamadas, 1)
})

test('20 tentativas simultaneas consultam o ERP no maximo 3 vezes', async () => {
  const ids = await Promise.all(Array.from({ length: 20 }, nova))
  await Promise.all(ids.map((id) => tentar(id, ERRADA)))
  assert.ok(chamadas <= 3, `chamadas: ${chamadas}`)
})

test('ERP fora nao gasta tentativa', async () => {
  const id = await nova()
  const t = randomUUID()
  falhar = true
  for (let i = 0; i < 4; i++) assert.deepEqual(await tentar(id, '1990-09-02', JOANA.cpf, t), { resultado: 'indisponivel' })
  falhar = false
  assert.equal((await tentar(id, '1990-09-02', JOANA.cpf, t)).resultado, 'verificado')
})

test('CPF bloqueado ocupa no maximo tres lugares na fila, e outro CPF nao e afetado', async () => {
  await errarTresVezes()
  const ids = await Promise.all(Array.from({ length: 12 }, nova))
  const r = await Promise.all(ids.map((id) => tentar(id, ERRADA)))
  assert.ok(r.every((x) => x.resultado === 'bloqueado'))
  const conta = async (modo: string) => (await banco.pool.query('SELECT count(*)::int n FROM atendimento.conversas WHERE modo = $1', [modo])).rows[0].n
  assert.equal(await conta('fila'), 3)
  const { rows: [aviso] } = await banco.pool.query(
    "SELECT m.texto FROM atendimento.mensagens m JOIN atendimento.conversas c ON c.id = m.conversa_id WHERE c.modo = 'encerrada' LIMIT 1")
  assert.match(aviso.texto, /Já há atendimentos abertos/)
  const outro = await nova()
  for (let i = 0; i < 3; i++) await tentar(outro, ERRADA, '12345678909')
  assert.equal(await conta('fila'), 4)
  // Quando o atendente encerra, o lugar volta a ficar livre.
  await banco.pool.query("UPDATE atendimento.conversas SET modo = 'encerrada' WHERE cpf_nao_verificado = $1", [JOANA.cpf])
  const depois = await nova()
  await tentar(depois, ERRADA)
  assert.equal((await conversa(depois)).modo, 'fila')
})
