import { diasEntre } from './datas.ts'

// Codigo de banco ficticio, para a linha nunca ser pagavel de verdade.
const BANCO = '000'

function modulo10(campo: string) {
  const soma = [...campo].reverse().reduce((total, digito, i) => {
    const n = Number(digito) * (i % 2 === 0 ? 2 : 1)
    return total + (n > 9 ? n - 9 : n)
  }, 0)
  return (10 - (soma % 10)) % 10
}

function modulo11(codigo: string) {
  const soma = [...codigo].reverse().reduce((t, d, i) => t + Number(d) * ((i % 8) + 2), 0)
  const digito = 11 - (soma % 11)
  return digito > 9 || digito === 0 ? 1 : digito
}

/** Os 10 ultimos digitos sao o valor em centavos, como em um boleto real. */
export function gerarLinhaDigitavel(boletoId: number, valorCentavos: number, vencimento: string) {
  // O fator de vencimento voltou a 1000 em 22/02/2025.
  const fator = String(1000 + diasEntre('2025-02-22', vencimento)).padStart(4, '0')
  const valor = String(valorCentavos).padStart(10, '0')
  const livre = String(boletoId).padStart(25, '0')
  const geral = modulo11(`${BANCO}9${fator}${valor}${livre}`)

  const c1 = `${BANCO}9${livre.slice(0, 5)}`
  const c2 = livre.slice(5, 15)
  const c3 = livre.slice(15)
  const separar = (c: string) => `${c.slice(0, 5)}.${c.slice(5)}${modulo10(c)}`
  return `${separar(c1)} ${separar(c2)} ${separar(c3)} ${geral} ${fator}${valor}`
}
