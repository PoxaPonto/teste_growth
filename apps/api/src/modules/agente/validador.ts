/** Constantes publicas da politica de 2026 (C2) e da tabela de encargos (C4). */
const PERMITIDOS = ['R$ 100,00', '30%', '2%', '1%']

const DINHEIRO = /R\$\s*(\d[\d.]*(?:,\d{1,2})?)|(\d[\d.]*,\d{2})(?!\d|\s*%)|(\d[\d.]*(?:,\d{1,2})?)\s*reais/gi
const PORCENTAGEM = /(\d+(?:[.,]\d+)?)\s*(?:%|por cento)/gi
const DATA = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/\d{4})?(?![\d/])/g
const PROTOCOLO = /protocolo[^.\n]{0,20}?\d/i

const numero = (t: string) => Math.round(Number(t.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.')) * 100)

function extrair(texto: string) {
  const achados = new Set<string>()
  for (const m of texto.matchAll(DINHEIRO)) achados.add(`$${numero((m[1] ?? m[2] ?? m[3])!)}`)
  for (const m of texto.matchAll(PORCENTAGEM)) achados.add(`%${numero(m[1]!)}`)
  for (const m of texto.matchAll(DATA)) achados.add(`data ${Number(m[1])}/${Number(m[2])}`)
  return achados
}

/**
 * Valores, porcentagens e datas que a IA escreveu e que nao estao em `fontes` (resultados das
 * ferramentas e mensagens anteriores do bot). Mensagens do associado nunca sao fonte.
 */
export function valoresSemOrigem(texto: string, fontes: string[]) {
  const conhecidos = extrair([...PERMITIDOS, ...fontes].join('\n'))
  const soltos = [...extrair(texto)].filter((v) => !conhecidos.has(v))
  if (PROTOCOLO.test(texto) && !fontes.some((f) => PROTOCOLO.test(f))) soltos.push('protocolo')
  return soltos
}
