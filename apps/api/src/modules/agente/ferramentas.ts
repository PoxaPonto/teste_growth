import { z } from 'zod'
import { hoje } from '../../lib/datas.ts'
import { competenciaBr, dataBr, reais } from '../../lib/formato.ts'
import type { ServicoAcordos } from '../acordos/servico.ts'
import type { ServicoCobranca } from '../cobranca/servico.ts'
import type { Anexo, MotivoFila } from '../conversas/repositorio.ts'
import type { Veiculo } from './instrucoes.ts'
import type { FerramentaIa } from './modelo.ts'
import type { Situacao } from './validador.ts'

export interface ContextoFerramenta {
  /** Vem da sessao verificada. A IA nao tem como informar outro associado. */
  associadoId: number
  conversaId: string
  veiculos: Veiculo[]
}
export interface ResultadoFerramenta {
  /** Volta para a IA e serve de fonte para o validador de valores. */
  dados: string
  /** Texto pronto, usado se a IA nao conseguir escrever uma resposta valida. */
  reserva?: string
  anexos?: Anexo[]
  /** Aviso que o associado precisa ler. O codigo acrescenta a resposta, sem depender da IA. */
  nota?: string
  /** Publica a `reserva` como resposta, sem voltar para a IA. */
  final?: true
  /** O que esta consulta provou. Sem isto, a IA nao pode dizer que algo foi pago ou quitado. */
  provas?: Situacao[]
  /** Encerra o turno e manda para um atendente. */
  transferir?: MotivoFila
}

const MOTIVOS = ['pedido_do_associado', 'desconto_ou_excecao', 'contestacao_de_valor', 'reclamacao', 'sinistro', 'comprovante', 'terceiro', 'outro_assunto'] as const

const esquemas = {
  consultar_divida: z.object({}),
  consultar_pagamentos: z.object({}),
  enviar_segunda_via: z.object({
    placa: z.string().optional().describe('Placa do veículo, se o associado indicou qual'),
    mes: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('Mês da mensalidade no formato AAAA-MM, se indicou qual'),
    todos: z.boolean().optional().describe('true só se ele escreveu que quer todos. "Me manda o boleto" não é pedir todos'),
  }),
  ver_opcoes_parcelamento: z.object({}),
  propor_acordo: z.object({
    vezes: z.number().int().describe('Total de pagamentos contando a entrada: 2, 3 ou 4'),
    entrada: z.number().positive().optional().describe('Valor da entrada em reais, só se ele quiser dar mais que o mínimo'),
  }),
  passar_para_atendente: z.object({ motivo: z.enum(MOTIVOS) }),
}
type Nome = keyof typeof esquemas

const DESCRICOES: Record<Nome, string> = {
  consultar_divida: 'Boletos em aberto do associado, com multa, juros e total atualizados.',
  consultar_pagamentos: 'Pagamentos já confirmados pelo banco e boletos que continuam em aberto.',
  enviar_segunda_via: 'Envia o boleto com PDF e linha digitável. Se houver mais de um possível, devolve a lista para perguntar qual.',
  ver_opcoes_parcelamento: 'Verifica se pode parcelar e devolve as opções permitidas.',
  propor_acordo: 'Mostra uma proposta de acordo com botão de confirmar. Não registra o acordo.',
  passar_para_atendente: 'Passa a conversa para um atendente humano e encerra a sua participação.',
}

/** Lista fechada. Nao existe ferramenta de baixa, desconto, isencao ou confirmacao de acordo. */
export const FERRAMENTAS: FerramentaIa[] = (Object.keys(esquemas) as Nome[]).map((name) => {
  const { $schema: _, ...parameters } = z.toJSONSchema(esquemas[name])
  return { type: 'function', function: { name, description: DESCRICOES[name], parameters } }
})

const json = (dados: unknown) => JSON.stringify(dados)
const MAXIMO_BOLETOS = 5

const MOTIVO_SEM_ACORDO: Record<string, string> = {
  sem_debito_vencido: 'Não há mensalidade vencida para parcelar.',
  acordo_em_andamento: 'Já existe um acordo em andamento, e só é permitido um por vez.',
  valor_insuficiente: 'O valor vencido é baixo demais para a parcela mínima de R$ 100,00.',
  parcelas_invalidas: 'O parcelamento é em até 4 vezes contando a entrada.',
  entrada_abaixo_do_minimo: 'A entrada precisa ser de pelo menos 30% do valor atualizado.',
  parcela_abaixo_do_minimo: 'Nessa condição a parcela fica abaixo do mínimo de R$ 100,00. Tente menos vezes ou outra entrada.',
}

export function criarFerramentas(cobranca: ServicoCobranca, acordos: ServicoAcordos) {
  const semAcordo = (motivo: string): ResultadoFerramenta =>
    motivo === 'atraso_acima_do_limite'
      ? { dados: json({ pode: false }), transferir: 'atraso_acima_do_limite' }
      : { dados: json({ pode: false, motivo: MOTIVO_SEM_ACORDO[motivo] }), reserva: MOTIVO_SEM_ACORDO[motivo]! }

  const acoes: { [N in Nome]: (args: z.infer<(typeof esquemas)[N]>, c: ContextoFerramenta) => Promise<ResultadoFerramenta> } = {
    async consultar_divida(_args, c) {
      const d = await cobranca.consultarDivida(c.associadoId)
      if (!d.itens.length) return { provas: ['sem_aberto'], dados: json({ boletos_em_aberto: 0 }), reserva: 'Você não tem boletos em aberto.' }
      const modelo = nomeDoVeiculo(c.veiculos)
      const linhas = d.itens.map((i) => i.diasAtraso
        ? `${modelo(i.placa)}, ${competenciaBr(i.competencia)}: ${reais(i.total)} (vencido há ${i.diasAtraso} dias)`
        : `${modelo(i.placa)}, ${competenciaBr(i.competencia)}: ${reais(i.total)} (vence em ${dataBr(i.vencimento)})`)
      return {
        provas: [d.totalVencido ? 'com_vencido' : 'sem_vencido'],
        dados: json({
          boletos: d.itens.map((i) => ({
            veiculo: modelo(i.placa), mes: competenciaBr(i.competencia), vencimento: dataBr(i.vencimento), dias_de_atraso: i.diasAtraso,
            valor_original: reais(i.original), multa: reais(i.multa), juros: reais(i.juros), total: reais(i.total),
          })),
          total_vencido_hoje: reais(d.totalVencido), total_a_vencer: reais(d.totalAVencer),
        }),
        reserva: [...linhas, `Total vencido hoje: ${reais(d.totalVencido)}.`].join('\n'),
      }
    },

    async consultar_pagamentos(_args, c) {
      const s = await cobranca.situacaoPagamentos(c.associadoId)
      const modelo = nomeDoVeiculo(c.veiculos)
      return {
        provas: ['pagamentos_consultados', !s.abertos.length ? 'sem_aberto' : s.abertos.some((b) => b.vencimento < hoje()) ? 'com_vencido' : 'sem_vencido'],
        dados: json({
          confirmados_recentes: s.confirmados.map((p) => ({ veiculo: modelo(p.placa), mes: competenciaBr(p.competencia), valor: reais(p.valor), pago_em: dataBr(p.pagoEm) })),
          ainda_em_aberto: s.abertos.map((b) => ({ veiculo: modelo(b.placa), mes: competenciaBr(b.competencia), vencimento: dataBr(b.vencimento) })),
          observacao: 'Um pagamento feito nos ultimos 2 dias uteis pode ainda nao aparecer.',
        }),
        reserva: s.abertos.length
          ? 'Ainda não recebi a confirmação do banco para os boletos em aberto. Isso leva até 2 dias úteis depois do pagamento, e a baixa é automática.'
          : 'Todos os seus pagamentos estão confirmados. Não há boleto em aberto.',
      }
    },

    async enviar_segunda_via({ placa, mes, todos }, c) {
      const abertos = await cobranca.boletosAbertos(c.associadoId)
      const modelo = nomeDoVeiculo(c.veiculos)
      const limpa = (p: string) => p.replace(/\W/g, '').toUpperCase()
      const achados = abertos.filter((b) => (!placa || limpa(b.placa) === limpa(placa)) && (!mes || b.competencia === mes))
      const descrever = (lista: typeof abertos) => lista.map((b) => ({ veiculo: modelo(b.placa), placa: b.placa, mes: b.competencia, vencimento: dataBr(b.vencimento) }))
      if (!achados.length) {
        return {
          ...(!abertos.length && { provas: ['sem_aberto'] }),
          dados: json({ enviado: false, motivo: 'nenhum boleto em aberto com esses dados', em_aberto: descrever(abertos) }),
          reserva: abertos.length ? 'Não encontrei boleto em aberto com esses dados. De qual veículo e mês você precisa?' : 'Você não tem boletos em aberto.',
        }
      }
      if (achados.length > 1 && !todos) {
        return {
          dados: json({ enviado: false, motivo: 'ha mais de um boleto; pergunte qual ou se quer todos', opcoes: descrever(achados) }),
          reserva: `Encontrei mais de um boleto em aberto:\n${achados.map((b) => `${modelo(b.placa)}, ${competenciaBr(b.competencia)}`).join('\n')}\nQual você quer?`,
        }
      }
      const vias = await Promise.all(achados.slice(0, MAXIMO_BOLETOS).map((b) => cobranca.emitirSegundaVia(c.associadoId, b.id)))
      const anexos = vias.filter((v) => v !== null)
      const semEncargos = anexos.some((a) => a.sem_encargos)
      return {
        anexos,
        dados: json({
          enviado: anexos.length > 0, quantidade: anexos.length, restantes: achados.length - anexos.length,
          boletos: anexos.map((a) => ({ veiculo: modelo(a.placa), mes: competenciaBr(a.competencia), valor: reais(a.valor), novo_vencimento: dataBr(a.vencimento) })),
        }),
        ...(semEncargos && { nota: 'O boleto traz o valor original da mensalidade. A multa e os juros do atraso não estão incluídos e podem ser cobrados depois.' }),
        reserva: anexos.length
          ? `Aqui está ${anexos.length === 1 ? 'o seu boleto' : 'cada boleto'}.`
          : 'Este boleto não está mais em aberto.',
      }
    },

    async ver_opcoes_parcelamento(_args, c) {
      const a = await acordos.avaliar(c.associadoId)
      if (a.situacao !== 'elegivel') return semAcordo(a.motivo)
      const opcoes = a.planos.map((p) => ({
        vezes: p.parcelas.length + 1, entrada: reais(p.entrada),
        parcelas: descreverParcelas(p.parcelas),
      }))
      return {
        dados: json({ pode: true, total_atualizado: reais(a.total), opcoes }),
        reserva: [`O total vencido é ${reais(a.total)}. Você pode parcelar assim:`,
          ...opcoes.map((o) => `${o.vezes} vezes: entrada de ${o.entrada} e mais ${o.parcelas}`), 'Qual você prefere?'].join('\n'),
      }
    },

    async propor_acordo({ vezes, entrada }, c) {
      const r = await acordos.propor(c.conversaId, c.associadoId, vezes - 1, entrada === undefined ? undefined : Math.round(entrada * 100))
      if (!r.ok) return semAcordo(r.motivo)
      return {
        anexos: [r.anexo],
        // Condicao de contrato: o texto inteiro vem do codigo.
        final: true,
        dados: json({ proposta_mostrada: true }),
        reserva: [
          `Esta é a proposta para o total de ${reais(r.anexo.total)}:`,
          `Entrada de ${reais(r.anexo.entrada)} e mais ${descreverParcelas(r.anexo.parcelas)}.`,
          'Ela vale só hoje. O acordo só é registrado quando você tocar em Confirmar, e as datas das parcelas aparecem em seguida. O atraso de qualquer parcela cancela o acordo e a dívida original volta a valer.',
        ].join('\n'),
      }
    },

    passar_para_atendente: async ({ motivo }) => ({ dados: json({ ok: true }), transferir: motivo }),
  }

  /** Argumento invalido volta como erro para a IA corrigir; nunca chega aos servicos. */
  return async (nome: string, argumentos: string, contexto: ContextoFerramenta): Promise<ResultadoFerramenta> => {
    if (!Object.hasOwn(esquemas, nome)) return { dados: json({ erro: 'ferramenta inexistente' }) }
    let bruto: unknown
    try { bruto = JSON.parse(argumentos || '{}') } catch { return { dados: json({ erro: 'argumentos invalidos' }) } }
    const args = esquemas[nome as Nome].safeParse(bruto)
    if (!args.success) return { dados: json({ erro: 'argumentos invalidos', campos: args.error.issues.map((i) => i.path.join('.')) }) }
    return (acoes[nome as Nome] as (a: unknown, c: ContextoFerramenta) => Promise<ResultadoFerramenta>)(args.data, contexto)
  }
}
export type ExecutarFerramenta = ReturnType<typeof criarFerramentas>

/** As primeiras parcelas podem ter 1 centavo a mais, entao agrupa por valor. */
function descreverParcelas(parcelas: number[]) {
  const grupos = [...new Set(parcelas)].map((v) => [parcelas.filter((p) => p === v).length, v] as const)
  return `${grupos.map(([n, v]) => `${n} de ${reais(v)}`).join(' e ')}`
}

const nomeDoVeiculo = (veiculos: Veiculo[]) => (placa: string) =>
  `${veiculos.find((v) => v.placa === placa)?.modelo ?? 'Veículo'} (${placa})`
