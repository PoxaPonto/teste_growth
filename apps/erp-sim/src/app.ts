import Fastify, { LogController, type FastifyServerOptions } from 'fastify'
import type pg from 'pg'
import { setTimeout as esperar } from 'node:timers/promises'
import { z } from 'zod'
import { COMPORTAMENTO_PADRAO, esquemaComportamento, type Comportamento } from './comportamento.ts'
import { hoje, somarDias, somarMeses } from './datas.ts'
import { calcularEncargos } from './encargos.ts'
import { gerarLinhaDigitavel } from './linha-digitavel.ts'
import { gerarPdf } from './pdf.ts'
import { ASSOCIADOS, semear } from './seed.ts'

interface Opcoes {
  comportamento?: Partial<Comportamento>
  urlPublica: string
  logger?: FastifyServerOptions['logger']
}

const reais = (centavos: number) => centavos / 100
const id = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) })
const dinheiro = z.number().nonnegative().max(1_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'use no maximo 2 casas decimais')

// Um boleto com pagamento compensado aparece como pago.
const BOLETOS = `
  SELECT b.id, b.associado_id, b.competencia, b.vencimento::text, b.valor_centavos, b.placa,
    CASE WHEN b.status = 'aberto' AND EXISTS (
      SELECT 1 FROM erp.pagamentos p WHERE p.boleto_id = b.id AND p.compensado_em <= $1)
    THEN 'pago' ELSE b.status END AS status
  FROM erp.boletos b`

interface Boleto {
  id: number; associado_id: number; competencia: string; vencimento: string
  valor_centavos: number; placa: string; status: 'aberto' | 'pago' | 'cancelado'
}

export function criarApp(pool: pg.Pool, opcoes: Opcoes) {
  const inicial = { ...COMPORTAMENTO_PADRAO, ...opcoes.comportamento }
  let comportamento = { ...inicial }
  // CPF vai na query string deste ERP, entao a URL nao e registrada.
  const app = Fastify({ logger: opcoes.logger ?? false, logController: new LogController({ disableRequestLogging: true }) })

  app.setErrorHandler((erro, req, resposta) => {
    if (erro instanceof z.ZodError) {
      return resposta.code(400).send({ erro: 'requisicao invalida', campos: erro.issues.map((i) => i.path.join('.')) })
    }
    const codigo = (erro as { statusCode?: number }).statusCode ?? 500
    if (codigo >= 500) req.log.error(erro)
    return resposta.code(codigo).send({ erro: codigo < 500 ? 'requisicao invalida' : 'erro interno' })
  })

  const buscarBoleto = async (boletoId: number) =>
    (await pool.query<Boleto>(`${BOLETOS} WHERE b.id = $2`, [hoje(), boletoId])).rows[0]

  app.get('/saude', async () => ({ ok: true }))

  // API documentada no anexo A, com lentidao e falhas.
  app.register(async (erp) => {
    erp.addHook('preHandler', async (req, resposta) => {
      const c = comportamento
      const base = req.routeOptions.url === '/boletos/:id/valor-atualizado' ? c.latencia_valor_ms : c.latencia_demais_ms
      await esperar(Math.random() < c.taxa_pico ? Math.max(base, c.latencia_pico_ms) : base)
      if (Math.random() < c.taxa_falha) {
        return resposta.code(Math.random() < 0.5 ? 500 : 503).send({ erro: 'ERP indisponivel' })
      }
    })

    erp.get('/associados', async (req, resposta) => {
      const { cpf } = z.object({ cpf: z.string().transform((v) => v.replace(/\D/g, '')) }).parse(req.query)
      const { rows } = await pool.query(
        `SELECT a.id, a.nome, a.cpf, a.data_nascimento::text, a.telefone, a.email,
           (SELECT json_agg(json_build_object('placa', v.placa, 'modelo', v.modelo) ORDER BY v.placa)
            FROM erp.veiculos v WHERE v.associado_id = a.id) AS veiculos
         FROM erp.associados a WHERE a.cpf = $1`, [cpf])
      return rows[0] ?? resposta.code(404).send({ erro: 'associado nao encontrado' })
    })

    erp.get('/associados/:id/boletos', async (req, resposta) => {
      const { id: associadoId } = id.parse(req.params)
      const { status } = z.object({ status: z.enum(['aberto', 'pago', 'cancelado']).optional() }).parse(req.query)
      const existe = await pool.query('SELECT 1 FROM erp.associados WHERE id = $1', [associadoId])
      if (!existe.rowCount) return resposta.code(404).send({ erro: 'associado nao encontrado' })
      const { rows } = await pool.query<Boleto>(
        `${BOLETOS} WHERE b.associado_id = $2 ORDER BY b.vencimento, b.id`, [hoje(), associadoId])
      return rows.filter((b) => !status || b.status === status).map((b) => ({
        id: b.id, competencia: b.competencia, vencimento: b.vencimento,
        valor_original: reais(b.valor_centavos), status: b.status, placa: b.placa,
      }))
    })

    erp.get('/boletos/:id/valor-atualizado', async (req, resposta) => {
      const boleto = await buscarBoleto(id.parse(req.params).id)
      if (!boleto) return resposta.code(404).send({ erro: 'boleto nao encontrado' })
      if (boleto.status !== 'aberto') return resposta.code(409).send({ erro: 'boleto nao esta aberto' })
      const e = calcularEncargos(boleto.valor_centavos, boleto.vencimento, hoje())
      return {
        valor_original: reais(boleto.valor_centavos), multa: reais(e.multa), juros: reais(e.juros),
        total: reais(e.total), calculado_em: new Date().toISOString(),
      }
    })

    erp.post('/boletos/:id/segunda-via', async (req, resposta) => {
      const boleto = await buscarBoleto(id.parse(req.params).id)
      if (!boleto) return resposta.code(404).send({ erro: 'boleto nao encontrado' })
      if (boleto.status !== 'aberto') return resposta.code(409).send({ erro: 'boleto nao esta aberto' })
      const minimo = somarDias(hoje(), 3)
      const vencimento = boleto.vencimento > minimo ? boleto.vencimento : minimo
      const linha = gerarLinhaDigitavel(boleto.id, boleto.valor_centavos, vencimento)
      const { rows } = await pool.query<{ token: string }>(
        `INSERT INTO erp.segundas_vias (boleto_id, linha_digitavel, novo_vencimento)
         VALUES ($1, $2, $3) RETURNING token`, [boleto.id, linha, vencimento])
      return {
        linha_digitavel: linha,
        url_pdf: `${opcoes.urlPublica}/documentos/${rows[0]!.token}.pdf`,
        novo_vencimento: vencimento,
      }
    })

    erp.get('/documentos/:arquivo', async (req, resposta) => {
      const { arquivo } = z.object({ arquivo: z.string() }).parse(req.params)
      const token = z.uuid().safeParse(arquivo.replace(/\.pdf$/, ''))
      const { rows } = token.success ? await pool.query(
        `SELECT a.nome, v.placa, v.modelo, b.competencia, s.novo_vencimento::text AS vencimento,
           b.valor_centavos AS "valorCentavos", s.linha_digitavel AS "linhaDigitavel"
         FROM erp.segundas_vias s JOIN erp.boletos b ON b.id = s.boleto_id
         JOIN erp.veiculos v ON v.placa = b.placa JOIN erp.associados a ON a.id = b.associado_id
         WHERE s.token = $1`, [token.data]) : { rows: [] }
      if (!rows[0]) return resposta.code(404).send({ erro: 'documento nao encontrado' })
      return resposta.type('application/pdf').send(await gerarPdf(rows[0]))
    })

    // Como na documentacao: cada chamada registra um novo acordo, sem idempotencia
    // e sem conferir a politica de parcelamento. Isso e papel de quem chama.
    erp.post('/acordos', async (req, resposta) => {
      const corpo = z.object({
        associado_id: z.number().int().positive(),
        boletos: z.array(z.number().int().positive()).min(1).max(100),
        // Quantidade de parcelas depois da entrada.
        parcelas: z.number().int().min(1).max(60),
        valor_entrada: dinheiro,
      }).parse(req.body)
      const { rows: boletos } = await pool.query<Boleto>(
        `${BOLETOS} WHERE b.associado_id = $2 AND b.id = ANY($3)`, [hoje(), corpo.associado_id, corpo.boletos])
      if (boletos.length !== corpo.boletos.length || boletos.some((b) => b.status !== 'aberto')) {
        return resposta.code(422).send({ erro: 'boletos invalidos para o associado' })
      }
      const total = boletos.reduce((s, b) => s + calcularEncargos(b.valor_centavos, b.vencimento, hoje()).total, 0)
      const entrada = Math.round(corpo.valor_entrada * 100)
      const saldo = total - entrada
      if (saldo < corpo.parcelas) return resposta.code(422).send({ erro: 'entrada maior que o debito' })
      const base = Math.floor(saldo / corpo.parcelas)
      // Os centavos que sobram vao para as primeiras parcelas.
      const parcelas = Array.from({ length: corpo.parcelas }, (_, i) => ({
        numero: i + 1,
        valor: reais(base + (i < saldo % corpo.parcelas ? 1 : 0)),
        vencimento: somarMeses(hoje(), i + 1),
      }))
      const { rows } = await pool.query<{ id: number }>(
        'INSERT INTO erp.acordos (associado_id, boletos, entrada_centavos, parcelas) VALUES ($1, $2, $3, $4) RETURNING id',
        [corpo.associado_id, corpo.boletos, entrada, JSON.stringify(parcelas)])
      if (comportamento.acordo_grava_sem_responder) {
        resposta.hijack()
        req.raw.socket.destroy()
        return
      }
      return resposta.code(201).send({ acordo_id: rows[0]!.id, parcelas })
    })

    erp.get('/pagamentos', async (req) => {
      const q = z.object({ associado_id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.query)
      const { rows } = await pool.query<{ boleto_id: number; valor: number; pago_em: string; compensado_em: string }>(
        `SELECT p.boleto_id, p.valor_centavos AS valor, p.pago_em::text, p.compensado_em::text
         FROM erp.pagamentos p JOIN erp.boletos b ON b.id = p.boleto_id
         WHERE b.associado_id = $1 AND p.compensado_em <= $2 ORDER BY p.pago_em DESC`, [q.associado_id, hoje()])
      return rows.map((p) => ({ ...p, valor: reais(p.valor) }))
    })

    // Uso do setor financeiro. O nosso backend nao tem cliente para esta rota.
    erp.post('/boletos/:id/baixa', async (req, resposta) => {
      const { id: boletoId } = id.parse(req.params)
      const r = await pool.query("UPDATE erp.boletos SET status = 'pago' WHERE id = $1 AND status = 'aberto'", [boletoId])
      return r.rowCount ? { id: boletoId, status: 'pago' } : resposta.code(409).send({ erro: 'boleto nao esta aberto' })
    })
  })

  // Fora da documentacao: controles para testes e evals.
  app.get('/_simulador', async () => comportamento)
  app.put('/_simulador', async (req) => {
    comportamento = { ...comportamento, ...esquemaComportamento.partial().parse(req.body) }
    return comportamento
  })
  app.get('/_simulador/associados', async () =>
    ASSOCIADOS.map(({ nome, cpf, nascimento, cenario, frase }) => ({ nome, cpf, nascimento, cenario, frase })))
  app.post('/_simulador/reiniciar', async () => {
    await semear(pool)
    comportamento = { ...inicial }
    return { ok: true }
  })

  return app
}
