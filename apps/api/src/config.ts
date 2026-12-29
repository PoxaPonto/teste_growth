import { z } from 'zod'

const esquema = z.object({
  DATABASE_URL: z.string().min(1),
  API_PORT: z.coerce.number().default(3001),
  ERP_URL: z.url(),
  MASTER_KEY: z.string().regex(/^[0-9a-f]{64}$/i),
  ATENDENTE_SENHA: z.string().min(8),
  ADMIN_SENHA: z.string().min(8),
})

const resultado = esquema.safeParse(process.env)
if (!resultado.success) {
  // Mostra so os nomes das variaveis, nunca os valores.
  const nomes = resultado.error.issues.map((i) => i.path.join('.')).join(', ')
  throw new Error(`Variaveis invalidas ou ausentes: ${nomes}. Rode: npm run setup`)
}

export const config = resultado.data
