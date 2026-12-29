import { cpfValido, limparCpf } from './cpf.ts'

const CPF = /(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}(?!\d)/
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const DATA = /(?<!\d)(\d{1,2})\s?[/.\-\s]\s?(\d{1,2})\s?[/.\-\s]\s?(\d{4}|\d{2})(?!\d)/
const DATA_JUNTA = /(?<!\d)(\d{2})(\d{2})(\d{4})(?!\d)/
const DATA_EXTENSO = new RegExp(`(?<!\\d)(\\d{1,2})\\s+de\\s+(${MESES.join('|')}|marco)\\s+(?:de\\s+)?(\\d{4})(?!\\d)`, 'i')

/** O que costuma acompanhar o CPF e a data e nao e um pedido. */
const ACOMPANHA = /(?<![\p{L}])(oi+e?|ol[áa]|opa|bom dia|boa tarde|boa noite|obrigad[oa]|por favor|pfv|cpf|data|nascimento|nasci(do|da)?|aniversário|aniversario|meu|minha|meus|dados|numero|número|é|eh|e|de|do|da|em|no|dia|o|a|os|sou|eu|aqui|esta|está|sim|ok|segue|aí|ai|são|sao)(?![\p{L}])/giu

const IDADE_MINIMA = 14

export interface Leitura {
  cpf: string | null
  /** AAAA-MM-DD. */
  nascimento: string | null
  /** Parece CPF ou data, mas nao da para usar. */
  problema: 'cpf_invalido' | 'data_invalida' | 'ano_incompleto' | 'numeros' | null
  /** Mensagem sem CPF, data nem outro numero longo. E o que fica gravado. */
  mascarado: string
  /** Sobrou texto alem dos dados: e um pedido, respondido depois da verificacao. */
  temPedido: boolean
}

function dataReal(dia: number, mes: number, ano: number) {
  const d = new Date(Date.UTC(ano, mes - 1, dia))
  const ok = ano >= 1900 && d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia && d.getTime() <= Date.now()
  return ok ? d.toISOString().slice(0, 10) : null
}

/** Le CPF e data de nascimento de uma mensagem livre. Funcao pura, sem IA. */
export function lerIdentificacao(texto: string): Leitura {
  let resto = texto
  let mascarado = texto
  let problema: Leitura['problema'] = null
  let cpf: string | null = null
  let nascimento: string | null = null

  const achadoCpf = resto.match(CPF)
  if (achadoCpf) {
    const numeros = limparCpf(achadoCpf[0])
    if (cpfValido(numeros)) cpf = numeros
    else problema = 'cpf_invalido'
    resto = resto.replace(achadoCpf[0], ' ')
    mascarado = mascarado.replace(achadoCpf[0], `***.***.***-${numeros.slice(-2)}`)
  }
  const extenso = resto.match(DATA_EXTENSO)
  const achadoData = extenso ?? resto.match(DATA) ?? resto.match(DATA_JUNTA)
  if (achadoData) {
    const nomeMes = achadoData[2]!.toLowerCase().replace('marco', 'março')
    const mes = extenso ? MESES.indexOf(nomeMes) + 1 : Number(achadoData[2])
    if (achadoData[3]!.length === 2) problema ??= 'ano_incompleto'
    else {
      nascimento = dataReal(Number(achadoData[1]), mes, Number(achadoData[3]))
      if (!nascimento) problema ??= 'data_invalida'
    }
    // Data recente e de boleto, nao de nascimento: fica no texto do pedido.
    const recente = achadoData[3]!.length === 4 && Number(achadoData[3]) > new Date().getUTCFullYear() - IDADE_MINIMA
    if (recente) nascimento = null
    else mascarado = mascarado.replace(achadoData[0], '**/**/****')
    if (recente) problema ??= 'data_invalida'
    resto = resto.replace(achadoData[0], ' ')
  }
  if (/\d(?:[.\-/\s]?\d){3,}/.test(resto) && !cpf && !nascimento) problema ??= 'numeros'
  // CPF com digito a mais ou telefone: nao precisa ficar gravado.
  const NUMERO_LONGO = /\d(?:[.\-\s]?\d){7,}/g
  mascarado = mascarado.replace(NUMERO_LONGO, '****')
  const sobra = resto.replace(NUMERO_LONGO, ' ').replace(ACOMPANHA, ' ').replace(/[^\p{L}]/gu, '')
  return { cpf, nascimento, problema, mascarado, temPedido: sobra.length >= 3 }
}
