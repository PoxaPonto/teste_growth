export class ErroApi extends Error {
  constructor(readonly status: number, readonly codigo: string) { super(codigo) }
}

/** status 0: sem conexao com o servidor. */
export async function chamar<T>(method: string, url: string, corpo?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, {
      method,
      ...(corpo !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }),
    })
  } catch {
    throw new ErroApi(0, 'sem_conexao')
  }
  const dados = await r.json().catch(() => null)
  if (!r.ok) throw new ErroApi(r.status, dados?.erro ?? 'erro_interno')
  return dados as T
}

const MENSAGENS: Record<string, string> = {
  sem_conexao: 'Sem conexão com o servidor. Verifique se ele está ligado e tente de novo.',
  senha_incorreta: 'Senha incorreta. Ela aparece no terminal ao rodar npm run setup.',
  muitas_requisicoes: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
  login_necessario: 'Sua sessão terminou. Entre de novo.',
  sem_permissao: 'Este login não tem acesso a esta tela.',
  chave_necessaria: 'Digite a chave deste provedor. A chave salva só vale para o provedor atual.',
  requisicao_invalida: 'Confira o modelo e a chave. Eles não podem ter espaços, e a chave precisa estar completa.',
}
export const explicar = (erro: unknown) =>
  (erro instanceof ErroApi && MENSAGENS[erro.codigo]) || 'O servidor não conseguiu concluir. Tente de novo.'
