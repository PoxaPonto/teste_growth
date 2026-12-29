// Prepara o ambiente: gera o .env, sobe o PostgreSQL e aplica as migracoes.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const arquivoEnv = fileURLToPath(new URL('../.env', import.meta.url))
const executar = (comando) => execSync(comando, { cwd: raiz, stdio: 'inherit' })
const parar = (texto) => { console.error(`\n${texto}\n`); process.exit(1) }

// Confere antes de criar qualquer coisa, com uma mensagem que diz o que fazer.
const [maior, menor] = process.versions.node.split('.').map(Number)
if (maior < 22 || (maior === 22 && menor < 12)) parar(`Precisa do Node.js 22.12 ou mais novo. O instalado e ${process.version}.`)
try {
  execSync('docker compose version', { stdio: 'ignore' })
  execSync('docker info', { stdio: 'ignore' })
} catch {
  parar('O Docker nao respondeu. Instale ou abra o Docker, espere ele iniciar e rode de novo: npm run setup')
}

if (!existsSync(arquivoEnv)) {
  const senhaBanco = randomBytes(16).toString('hex')
  writeFileSync(arquivoEnv, [
    `DB_PASSWORD=${senhaBanco}`,
    `DATABASE_URL=postgres://growth:${senhaBanco}@127.0.0.1:5434/growth`,
    'API_PORT=3001',
    'ERP_PORT=3002',
    'ERP_URL=http://127.0.0.1:3002',
    'MODO_DEMONSTRACAO=true',
    `MASTER_KEY=${randomBytes(32).toString('hex')}`,
    `ATENDENTE_SENHA=${randomBytes(6).toString('hex')}`,
    `ADMIN_SENHA=${randomBytes(6).toString('hex')}`,
    '',
  ].join('\n'), { mode: 0o600 })
  console.log('.env criado.')
} else {
  console.log('.env ja existe e foi mantido.')
}

// Um usuario do banco para cada processo. Em um .env antigo, acrescenta so o que falta.
const lerEnv = (nome) => readFileSync(arquivoEnv, 'utf8').match(new RegExp(`^${nome}=(.*)$`, 'm'))?.[1]?.trim()
for (const [variavel, usuario] of [['API_DATABASE_URL', 'growth_api'], ['ERP_DATABASE_URL', 'growth_erp']]) {
  if (lerEnv(variavel)) continue
  const url = new URL(lerEnv('DATABASE_URL'))
  url.username = usuario
  url.password = randomBytes(16).toString('hex')
  appendFileSync(arquivoEnv, `\n${variavel}=${url.href}\n`)
}

executar('docker compose up -d --wait')
try {
  executar('npm run migrate')
} catch {
  parar('Nao foi possivel preparar o banco. Se voce ja instalou este projeto em outra pasta, o banco antigo tem outra senha.\nPara apagar o banco antigo e os dados dele: docker compose down -v\nDepois rode de novo: npm run setup')
}
executar('npm run seed -w erp-sim -- --se-vazio')

console.log('\nPronto. Rode: npm start')
console.log(`Senha do atendente:     ${lerEnv('ATENDENTE_SENHA')}`)
console.log(`Senha do administrador: ${lerEnv('ADMIN_SENHA')}`)
