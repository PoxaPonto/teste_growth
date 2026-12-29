export class SemVaga extends Error {}

/**
 * No maximo `total` tarefas ao mesmo tempo; as demais esperam a vez por ate `esperaMs`.
 * Quem recebe SemVaga tem certeza de que a tarefa nem comecou.
 */
export function criarVagas(total: number, esperaMs: number) {
  const fila: (() => void)[] = []
  let ocupadas = 0

  const entrar = (naFrente: boolean) => new Promise<void>((ok, falhar) => {
    if (ocupadas < total) { ocupadas++; ok(); return }
    const chamar = () => { clearTimeout(relogio); ok() }
    const relogio = setTimeout(() => { fila.splice(fila.indexOf(chamar), 1); falhar(new SemVaga('sem vaga')) }, esperaMs)
    if (naFrente) fila.unshift(chamar)
    else fila.push(chamar)
  })
  // A vaga passa direto para o proximo da fila.
  const sair = () => { const proximo = fila.shift(); if (proximo) proximo(); else ocupadas-- }

  return async function usar<T>(tarefa: () => Promise<T>, naFrente = false): Promise<T> {
    await entrar(naFrente)
    try { return await tarefa() } finally { sair() }
  }
}
