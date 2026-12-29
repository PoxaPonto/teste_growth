import { diasEntre } from './datas.ts'

/** Tabela de encargos (anexo C4): multa de 2% e juros de 1% ao mes, por dia de atraso. */
export function calcularEncargos(valorCentavos: number, vencimento: string, data: string) {
  const dias = Math.max(0, diasEntre(vencimento, data))
  const multa = dias > 0 ? Math.round(valorCentavos * 0.02) : 0
  const juros = Math.round((valorCentavos * dias) / 3000)
  return { multa, juros, total: valorCentavos + multa + juros }
}
