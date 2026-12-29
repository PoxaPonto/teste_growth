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

/** O que as consultas deste turno provaram. Vazio: nada foi consultado. */
export type Situacao = 'sem_aberto' | 'sem_vencido' | 'com_vencido' | 'pagamentos_consultados'

const SEM_DEBITO = /n[ãa]o (?:h[áa]|tem|existem?|consta[m]?|possui|localizei|encontrei)[^,;]{0,25}(?:(?:d[ée]bito|d[íi]vida|pend[êe]ncia)s?(?! vencid)|(?:boleto|mensalidade|valor)\S* (?:em aberto|pendente))|nada (?:em aberto|pendente)|nenhum[a]? (?:d[ée]bito|d[íi]vida|pend[êe]ncia|(?:boleto|mensalidade) (?:em aberto|pendente))/i
const QUITADO = /quitad[oa]/i
const EM_DIA = /(?:est[áa]|est[ãa]o|tudo) em dia/i
const PAGO = /(?:pagamento|boleto|mensalidade)s?[^,;]{0,40}(?:foi|foram|est[áa]|est[ãa]o|consta[m]?)(?: como)? (?:confirmad|compensad|pag[oa]|baixad)/i
// Frase que nega ou explica uma regra nao afirma que algo foi pago.
const NAO_AFIRMA = /(?:^|\s)(?:n[ãa]o|ainda|quando|ap[óo]s|depois|assim que|se|at[ée])\s/i

/**
 * Afirmacoes de que nao ha divida ou de que algo foi pago, sem consulta que prove.
 * Um texto do associado imitando o resultado de uma ferramenta nao serve de prova.
 */
export function afirmacoesSemProva(texto: string, provas: ReadonlySet<Situacao>) {
  const soltas: string[] = []
  for (const frase of texto.split(/[.!?\n]+/)) {
    const afirma = !NAO_AFIRMA.test(frase)
    // "Nao achei boleto em aberto para a placa X" fala da busca, nao da divida.
    if (((SEM_DEBITO.test(frase) && !/placa/i.test(frase)) || (afirma && QUITADO.test(frase))) && !provas.has('sem_aberto')) soltas.push('sem debito')
    if (afirma && EM_DIA.test(frase) && !provas.has('sem_aberto') && !provas.has('sem_vencido')) soltas.push('em dia')
    if (afirma && PAGO.test(frase) && !provas.has('pagamentos_consultados')) soltas.push('pago')
  }
  return soltas
}

const PASSAGEM = /(?:\b(?:vou|irei|vamos)\b[^,;]{0,20}(?:passar|transferir|encaminhar|direcionar|chamar)|\bestou[^,;]{0,12}(?:passando|transferindo|encaminhando|direcionando|chamando)|\b(?:passei|transferi|encaminhei|chamei)\b).{0,60}(?:atendente|atendimento|humano|pessoa|equipe)/i

/** A IA disse que passou, ou vai passar, para um atendente. Oferta e pergunta nao contam. */
export const prometeAtendente = (texto: string) =>
  (texto.match(/[^.!?\n]+[.!?]?/g) ?? []).some((f) => PASSAGEM.test(f) && !f.endsWith('?') && !/(?:^|,)\s*caso\s|(?:^|\s)(?:se|quando)\s/i.test(f))
