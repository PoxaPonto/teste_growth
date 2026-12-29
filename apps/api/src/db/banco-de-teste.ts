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
  const pool = new pg.Pool({ connectionString: url.href })
  const remover = async () => {
    await pool.end()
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
    await migrar(pool)
  } catch (erro) {
    await remover()
    throw erro
  }
  return { pool, remover }
}
