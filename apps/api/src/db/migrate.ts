import { readdir, readFile } from 'node:fs/promises'
import { pool } from './pool.ts'

const pasta = new URL('./migrations/', import.meta.url)
const cliente = await pool.connect()

try {
  // Evita duas migracoes ao mesmo tempo.
  await cliente.query('SELECT pg_advisory_lock(7301)')
  await cliente.query(`CREATE TABLE IF NOT EXISTS public.migracoes (
    nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())`)
  const { rows } = await cliente.query<{ nome: string }>('SELECT nome FROM public.migracoes')
  const aplicadas = new Set(rows.map((r) => r.nome))

  for (const nome of (await readdir(pasta)).filter((n) => n.endsWith('.sql')).sort()) {
    if (aplicadas.has(nome)) continue
    await cliente.query('BEGIN')
    try {
      await cliente.query(await readFile(new URL(nome, pasta), 'utf8'))
      await cliente.query('INSERT INTO public.migracoes (nome) VALUES ($1)', [nome])
      await cliente.query('COMMIT')
    } catch (erro) {
      await cliente.query('ROLLBACK')
      throw erro
    }
    console.log(`Migracao aplicada: ${nome}`)
  }
  console.log('Banco atualizado.')
} finally {
  cliente.release()
  await pool.end()
}
