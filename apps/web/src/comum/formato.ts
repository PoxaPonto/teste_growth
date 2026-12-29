export const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const dataBr = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
export const mesBr = (c: string) => c.split('-').reverse().join('/')
export const hora = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
export const cpfBr = (c: string) => c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')

/** Agrupa parcelas iguais: "3 de R$ 137,82". */
export const parcelasBr = (p: number[]) =>
  [...new Set(p)].map((v) => `${p.filter((x) => x === v).length} de ${reais(v)}`).join(' e ')
