import type pg from 'pg'
import { criarCifra } from '../../lib/cifra.ts'
import type { Provedor } from './provedores.ts'

export interface ConfigIa { provedor: Provedor; modelo: string; chave: string }
interface Linha { provedor: Provedor; modelo: string; chave_cifrada: Buffer; chave_final: string; atualizada_em: Date }

export function criarServicoConfiguracao(pool: pg.Pool, chaveMestra: string) {
  const cifra = criarCifra(chaveMestra, 'chave-ia')
  const ler = async () => (await pool.query<Linha>('SELECT * FROM atendimento.config_ia WHERE id = 1')).rows[0]

  return {
    /** O que pode ir para o navegador: da chave, so os 4 ultimos caracteres. */
    async resumo() {
      const c = await ler()
      return c ? { provedor: c.provedor, modelo: c.modelo, chave_final: c.chave_final, atualizada_em: c.atualizada_em } : null
    },

    /** Sem chave nova, mantem a atual, desde que o provedor seja o mesmo. */
    async salvar({ provedor, modelo, chave }: { provedor: Provedor; modelo: string; chave?: string | undefined }) {
      if (!chave) {
        const { rowCount } = await pool.query(
          'UPDATE atendimento.config_ia SET modelo = $2, atualizada_em = now() WHERE id = 1 AND provedor = $1', [provedor, modelo])
        return rowCount === 1
      }
      await pool.query(
        `INSERT INTO atendimento.config_ia (provedor, modelo, chave_cifrada, chave_final) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET provedor = excluded.provedor, modelo = excluded.modelo,
           chave_cifrada = excluded.chave_cifrada, chave_final = excluded.chave_final, atualizada_em = now()`,
        [provedor, modelo, cifra.cifrar(chave, provedor), chave.slice(-4)])
      return true
    },

    /** So para uso interno do servidor e dos evals. */
    async obterComChave(): Promise<ConfigIa | null> {
      const c = await ler()
      return c ? { provedor: c.provedor, modelo: c.modelo, chave: cifra.decifrar(c.chave_cifrada, c.provedor) } : null
    },
  }
}
export type ServicoConfiguracao = ReturnType<typeof criarServicoConfiguracao>
