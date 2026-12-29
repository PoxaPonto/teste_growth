export const limparCpf = (cpf: string) => cpf.replace(/\D/g, '')

/** Confere os digitos verificadores. Espera 11 digitos sem mascara. */
export function cpfValido(cpf: string) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false
  return [9, 10].every((n) => {
    const soma = [...cpf.slice(0, n)].reduce((s, d, i) => s + Number(d) * (n + 1 - i), 0)
    return ((soma * 10) % 11) % 10 === Number(cpf[n])
  })
}
