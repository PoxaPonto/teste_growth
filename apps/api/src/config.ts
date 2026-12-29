import { z } from 'zod'

const esquema = z.object({
  API_DATABASE_URL: z.string().min(1),
  API_PORT: z.coerce.number().default(3001),
  ERP_URL: z.url(),
  /** Mostra os dados ficticios de teste ao lado do chat. Nunca ligar com um ERP de verdade. */
  MODO_DEMONSTRACAO: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Depois destes prazos, os dados sao apagados sozinhos. */
  GUARDAR_CONVERSAS_DIAS: z.coerce.number().int().min(1).default(90),
  GUARDAR_COMPROVANTES_DIAS: z.coerce.number().int().min(1).default(30),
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
