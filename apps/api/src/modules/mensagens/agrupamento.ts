/** Quanto esperar por mais mensagens antes de responder. */
export const ESPERA = { saudacaoMs: 3000, pedidoMs: 1000, maximoMs: 5000 }

const SAUDACAO = /^(oi+e?|ol[aá]|opa|e a[ií]|bom dia|boa tarde|boa noite|tudo bem|td bem|al[oô])$/

/** "oi" e "bom dia" costumam vir antes do pedido, entao vale esperar um pouco mais. */
export function ehSaudacao(texto: string) {
  const partes = texto.toLowerCase().split(/[\s]*[,.!?\n]+[\s]*/).filter(Boolean)
  return partes.length > 0 && partes.every((p) => SAUDACAO.test(p.trim()))
}
