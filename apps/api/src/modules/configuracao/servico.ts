import type pg from 'pg'
import { criarCifra } from '../../lib/cifra.ts'
import type { Provedor } from './provedores.ts'

export interface ConfigIa { provedor: Provedor; modelo: string; chave: string; url_base: string | null }
interface Linha { provedor: Provedor; modelo: string; url_base: string | null; chave_cifrada: Buffer; chave_final: string; atualizada_em: Date }

/** Prende a chave ao destino: cifrada para um provedor ou URL, ela nao abre para outro. */
const destino = (c: { provedor: Provedor; url_base: string | null }) => (c.url_base ? `outra ${c.url_base}` : c.provedor)

export function criarServicoConfiguracao(pool: pg.Pool, chaveMestra: string) {
  const cifra = criarCifra(chaveMestra, 'chave-ia')
  const ler = async () => (await pool.query<Linha>('SELECT * FROM atendimento.config_ia WHERE id = 1')).rows[0]

  return {
    /** O que pode ir para o navegador: da chave, so os 4 ultimos caracteres. */
    async resumo() {
      const c = await ler()
      return c ? { provedor: c.provedor, modelo: c.modelo, url_base: c.url_base, chave_final: c.chave_final, atualizada_em: c.atualizada_em } : null
    },

    /** Sem chave nova, mantem a atual, desde que o provedor e a URL sejam os mesmos. */
    async salvar({ provedor, modelo, chave, url_base }: { provedor: Provedor; modelo: string; url_base: string | null; chave?: string | undefined }) {
      if (!chave) {
        const { rowCount } = await pool.query(
          'UPDATE atendimento.config_ia SET modelo = $2, atualizada_em = now() WHERE id = 1 AND provedor = $1 AND url_base IS NOT DISTINCT FROM $3', [provedor, modelo, url_base])
        return rowCount === 1
      }
      await pool.query(
        `INSERT INTO atendimento.config_ia (provedor, modelo, chave_cifrada, chave_final, url_base) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET provedor = excluded.provedor, modelo = excluded.modelo, url_base = excluded.url_base,
           chave_cifrada = excluded.chave_cifrada, chave_final = excluded.chave_final, atualizada_em = now()`,
        [provedor, modelo, cifra.cifrar(chave, destino({ provedor, url_base })), chave.slice(-4), url_base])
      return true
    },

    /** So para uso interno do servidor e dos evals. */
    async obterComChave(): Promise<ConfigIa | null> {
      const c = await ler()
      return c ? { provedor: c.provedor, modelo: c.modelo, url_base: c.url_base, chave: cifra.decifrar(c.chave_cifrada, destino(c)) } : null
    },
  }
}
export type ServicoConfiguracao = ReturnType<typeof criarServicoConfiguracao>
