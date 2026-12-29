import { diasEntre } from '../../lib/datas.ts'

/**
 * Politica de parcelamento de 2026 (anexo C2), em vigor desde 01/03/2026.
 * "Ate 4 vezes" e a entrada mais ate 3 parcelas. Valores em centavos.
 */
export const POLITICA = {
  entradaMinimaPercentual: 30,
  maximoParcelasAposEntrada: 3,
  parcelaMinima: 100_00,
  // Artigo 15 do regulamento: acima disso o caso vai para um atendente.
  maximoDiasAtraso: 90,
} as const

export interface Debito {
  boletoId: number
  vencimento: string
  /** Valor atualizado devolvido pelo ERP, com multa e juros. */
  total: number
}

export interface Plano {
  total: number
  entrada: number
  parcelas: number[]
}

export type MotivoPlanoInvalido = 'parcelas_invalidas' | 'entrada_abaixo_do_minimo' | 'parcela_abaixo_do_minimo'
export type ResultadoPlano =
  | { ok: true; plano: Plano }
  | { ok: false; motivo: MotivoPlanoInvalido }

export type Avaliacao =
  | { situacao: 'elegivel'; boletos: number[]; total: number; entradaMinima: number; planos: Plano[] }
  | { situacao: 'recusado'; motivo: 'sem_debito_vencido' | 'acordo_em_andamento' | 'valor_insuficiente' }
  | { situacao: 'humano'; motivo: 'atraso_acima_do_limite' }

function exigirCentavos(valor: number) {
  if (!Number.isSafeInteger(valor) || valor <= 0) throw new RangeError('Valor deve ser inteiro positivo, em centavos')
}

/** Arredonda para cima, para a entrada nunca ficar abaixo de 30%. */
export const entradaMinima = (total: number) =>
  Math.ceil((total * POLITICA.entradaMinimaPercentual) / 100)

/** Monta um plano e confere a politica. Sem `entrada`, usa a minima. */
export function montarPlano(total: number, quantidade: number, entrada = entradaMinima(total)): ResultadoPlano {
  exigirCentavos(total)
  exigirCentavos(entrada)
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > POLITICA.maximoParcelasAposEntrada) {
    return { ok: false, motivo: 'parcelas_invalidas' }
  }
  if (entrada < entradaMinima(total)) return { ok: false, motivo: 'entrada_abaixo_do_minimo' }

  const saldo = total - entrada
  const base = Math.floor(saldo / quantidade)
  if (base < POLITICA.parcelaMinima) return { ok: false, motivo: 'parcela_abaixo_do_minimo' }
  // Os centavos que sobram vao para as primeiras parcelas, como faz o ERP.
  const parcelas = Array.from({ length: quantidade }, (_, i) => base + (i < saldo % quantidade ? 1 : 0))
  return { ok: true, plano: { total, entrada, parcelas } }
}

/** Decide se o associado pode parcelar e quais planos podem ser oferecidos. */
export function avaliarParcelamento(debitos: Debito[], temAcordoAtivo: boolean, data: string): Avaliacao {
  if (temAcordoAtivo) return { situacao: 'recusado', motivo: 'acordo_em_andamento' }

  // So mensalidade em atraso pode ser parcelada; a que vence hoje ainda nao esta.
  const vencidos = debitos.filter((d) => diasEntre(d.vencimento, data) > 0)
  if (!vencidos.length) return { situacao: 'recusado', motivo: 'sem_debito_vencido' }
  if (vencidos.some((d) => diasEntre(d.vencimento, data) > POLITICA.maximoDiasAtraso)) {
    return { situacao: 'humano', motivo: 'atraso_acima_do_limite' }
  }

  const total = vencidos.reduce((soma, d) => {
    exigirCentavos(d.total)
    return soma + d.total
  }, 0)
  const planos: Plano[] = []
  for (let n = 1; n <= POLITICA.maximoParcelasAposEntrada; n++) {
    const resultado = montarPlano(total, n)
    if (resultado.ok) planos.push(resultado.plano)
  }
  if (!planos.length) return { situacao: 'recusado', motivo: 'valor_insuficiente' }
  return {
    situacao: 'elegivel', boletos: vencidos.map((d) => d.boletoId),
    total, entradaMinima: entradaMinima(total), planos,
  }
}
