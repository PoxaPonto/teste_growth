export class ErroApi extends Error {
  constructor(readonly status: number, readonly codigo: string) { super(codigo) }
}

/** status 0: sem conexao com o servidor. */
export const chamar = <T>(method: string, url: string, corpo?: unknown) => pedir<T>(url, {
  method,
  // O ERP pode levar mais de 10 s nos picos; acima disto, considera sem conexao.
  signal: AbortSignal.timeout(30_000),
  ...(corpo !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }),
})
export const enviarImagem = (url: string, imagem: File) =>
  pedir(url, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'content-type': imagem.type }, body: imagem })

async function pedir<T>(url: string, opcoes: RequestInit): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, opcoes)
  } catch {
    throw new ErroApi(0, 'sem_conexao')
  }
  const dados = await r.json().catch(() => null)
  if (!r.ok) throw new ErroApi(r.status, dados?.erro ?? 'erro_interno')
  return dados as T
}

const MENSAGENS: Record<string, string> = {
  sem_conexao: 'Sem conexão. Confira sua internet e tente de novo.',
  senha_incorreta: 'Senha incorreta. Ela aparece no terminal ao rodar npm run setup.',
  muitas_requisicoes: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
  login_necessario: 'Sua sessão terminou. Entre de novo.',
  sem_permissao: 'Este login não tem acesso a esta tela.',
  chave_necessaria: 'Digite a chave deste provedor. A chave salva só vale para o provedor atual.',
  requisicao_invalida: 'Confira os dados digitados e tente de novo.',
  url_invalida: 'Use um endereço público que comece com https://, sem usuário nem parâmetros.',
  muitas_mensagens: 'Muitas mensagens em pouco tempo. Espere um minuto.',
  encerrada: 'A conversa já foi encerrada.',
  imagem_invalida: 'Este arquivo não é uma imagem PNG, JPG ou WebP.',
  muitos_comprovantes: 'O limite é de 5 imagens por conversa.',
  arquivo_grande: 'A imagem passa de 5 MB. Envie uma menor.',
  estado_mudou: 'Esta conversa mudou enquanto você olhava. Confira a situação atual.',
}
export const explicar = (erro: unknown) =>
  (erro instanceof ErroApi && MENSAGENS[erro.codigo]) || 'O servidor não conseguiu concluir. Tente de novo.'
