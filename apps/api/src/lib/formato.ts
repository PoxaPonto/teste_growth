export const reais = (centavos: number) =>
  `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const dataBr = (data: string) => data.split('-').reverse().join('/')
/** 2026-12 -> 12/2026 */
export const competenciaBr = (c: string) => c.split('-').reverse().join('/')
