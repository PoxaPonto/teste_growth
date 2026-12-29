import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

const ALGORITMO = 'aes-256-gcm'

/**
 * AES-256-GCM. `contexto` faz parte da autenticacao: um texto cifrado para um contexto
 * nao abre em outro.
 */
export function criarCifra(chaveMestra: string, finalidade: string) {
  const chave = Buffer.from(hkdfSync('sha256', Buffer.from(chaveMestra, 'hex'), '', finalidade, 32))
  return {
    cifrar(texto: string, contexto: string) {
      const iv = randomBytes(12)
      const c = createCipheriv(ALGORITMO, chave, iv).setAAD(Buffer.from(contexto))
      const corpo = Buffer.concat([c.update(texto, 'utf8'), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), corpo])
    },
    decifrar(dados: Buffer, contexto: string) {
      const d = createDecipheriv(ALGORITMO, chave, dados.subarray(0, 12), { authTagLength: 16 })
        .setAAD(Buffer.from(contexto)).setAuthTag(dados.subarray(12, 28))
      return Buffer.concat([d.update(dados.subarray(28)), d.final()]).toString('utf8')
    },
  }
}
