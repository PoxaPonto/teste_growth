import pg from 'pg'
import { randomBytes } from 'node:crypto'
import { setTimeout as esperar } from 'node:timers/promises'
import { migrar } from './migrar.ts'

/** Cria um banco descartavel e migrado, para os testes nao tocarem nos dados de desenvolvimento. */
export async function criarBancoDeTeste() {
  const nome = `growth_teste_${randomBytes(6).toString('hex')}`
  const url = new URL(process.env.DATABASE_URL!)
  const admin = new pg.Client({ connectionString: url.href })
  await admin.connect()
  await admin.query(`CREATE DATABASE ${nome}`)
  url.pathname = `/${nome}`
  const dono = new pg.Pool({ connectionString: url.href })
  // Os testes usam as mesmas permissoes de producao.
  const pool = new pg.Pool({ connectionString: url.href, options: '-c role=growth_api' })
  const poolErp = new pg.Pool({ connectionString: url.href, options: '-c role=growth_erp' })
  const remover = async () => {
    await Promise.all([dono.end(), pool.end(), poolErp.end()])
    // `end` volta antes de o servidor fechar as conexoes; espera ate 3 s por elas.
    for (let i = 0; i < 60; i++) {
      const { rowCount } = await admin.query('SELECT 1 FROM pg_stat_activity WHERE datname = $1', [nome])
      if (!rowCount) break
      await esperar(50)
    }
    await admin.query(`DROP DATABASE ${nome} WITH (FORCE)`)
    await admin.end()
  }
  try {
    await migrar(dono)
  } catch (erro) {
    await remover()
    throw erro
  }
  return { pool, poolErp, dono, remover }
}
