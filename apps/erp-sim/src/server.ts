import Fastify from 'fastify'

const app = Fastify({ logger: true })

app.get('/saude', async () => ({ ok: true }))

await app.listen({ port: Number(process.env.ERP_PORT ?? 3002), host: '127.0.0.1' })
