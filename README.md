# Autoatendimento de cobrança

Chatbot de cobrança e autoatendimento para associados, com passagem para atendente humano.

Stack: React, Node.js + TypeScript e PostgreSQL. PDF e dados são fictícios.

## Como rodar

Precisa de Git, Node.js 22.12 ou mais novo e do Docker aberto. As portas 5173, 3001, 3002 e 5434 precisam estar livres.

```bash
git clone https://github.com/PoxaPonto/teste_growth.git
cd teste_growth
npm install
npm run setup
npm start
```

O `setup` gera o `.env`, sobe o banco e mostra as senhas do atendente e do administrador. Se você já tinha uma versão anterior, rode `npm run setup` de novo: ele mantém os dados e cria os usuários novos do banco.

Depois, abra http://127.0.0.1:5173/admin, entre como administrador e cadastre o provedor, o modelo e a chave da IA.

| Tela | Endereço |
|---|---|
| Chat do associado | http://127.0.0.1:5173 |
| Painel do atendente | http://127.0.0.1:5173/atendente |
| Configuração da IA | http://127.0.0.1:5173/admin |
| Métricas | http://127.0.0.1:5173/admin/metricas |

## Como testar

Ao lado do chat há uma lista com 10 associados fictícios. Clique no CPF, na data ou na frase para preencher a mensagem. No celular, ela abre em **Dados para teste**.

- **Recomeçar os testes** apaga conversas, acordos e bloqueios. Pede que você entre antes como administrador, em `/admin`. A configuração da IA fica como está.
- Para esconder a lista, use `MODO_DEMONSTRACAO=false` no `.env` e reinicie.
- Para simular o ERP lento ou fora do ar, veja o [simulador](apps/erp-sim/README.md).

### Prazo dos dados

Conversas sem mensagem há 90 dias e comprovantes com mais de 30 são apagados sozinhos. A exceção é a conversa com um acordo ainda sem confirmação do ERP, que fica guardada até um atendente resolver. Para mudar os prazos, defina `GUARDAR_CONVERSAS_DIAS` e `GUARDAR_COMPROVANTES_DIAS` no `.env`.

### Provedores de IA

OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Mistral e DeepSeek. **Outra API** aceita qualquer serviço público que use o formato Chat Completions da OpenAI com ferramentas. **Salvar e testar** faz uma chamada real e explica o erro, se houver.

Só o Gemini foi testado com chave de verdade.

Para avaliar, sugiro `gpt-6-luna` (OpenAI) ou `claude-haiku-5-5` (Anthropic). Pela documentação da OpenAI, `gpt-6-astra` e `gpt-6.1-sol` não aceitam ferramentas no formato Chat Completions, então não funcionam aqui.

## Avaliar o agente

```bash
npm run eval
```

Usa a IA cadastrada na tela de configuração. Detalhes e último resultado em [EVALS.md](EVALS.md).

**Última rodada, no Gemini gratuito:** 39 de 39 casos passaram. O p95 da resposta foi de 11,1 s, acima da meta de 8 s.

Uma rodada tem 39 conversas. No plano gratuito do Gemini, ela leva alguns minutos e usa cerca de 60 das 500 chamadas do dia.

Os testes de código não usam IA, mas precisam do `npm run setup` feito e do Docker aberto:

```bash
npm test
```

## Se algo der errado

| Problema | O que fazer |
|---|---|
| "O Docker nao respondeu" | Abra o Docker, espere iniciar e rode `npm run setup` de novo |
| Erro de senha do banco, com o projeto já instalado em outra pasta | `docker compose down -v` apaga o banco antigo e os dados dele. Depois, `npm run setup` |
| Porta em uso | Feche o programa que usa a porta e rode `npm start` de novo |
| Esqueci as senhas do painel | Rode `npm run setup` de novo. Ele mostra as senhas e mantém os dados |
| O bot passa tudo para um atendente | Falta configurar a IA, ou a cota acabou. Em `/admin`, use **Salvar e testar** ou, se já houver uma IA salva, **Testar conexão** |

Para parar, use `Ctrl+C`. Para desligar também o banco, sem apagar os dados: `docker compose stop`.

## Estrutura

| Pasta | O que é |
|---|---|
| `apps/api` | Backend, monólito modular: regras, agente e integração com o ERP |
| `apps/erp-sim` | [Simulador do ERP](apps/erp-sim/README.md), em processo separado |
| `evals` | Casos de avaliação e o programa que os executa |
| `apps/web` | Chat do associado, painel do atendente e configuração |

## Onde encontrar

### Telas da aplicação

- **Chat do associado:** `/`
- **Painel do atendente:** `/atendente`
- **Configuração da IA:** `/admin`
- **Métricas:** `/admin/metricas`

### Principais módulos do backend

| Caminho | Conteúdo |
|---|---|
| `apps/api/src/modules/agente/` | Agente de IA, ferramentas, instruções e validações |
| `apps/api/src/modules/identidade/` | Identificação e validação dos associados |
| `apps/api/src/modules/acordos/` | Regras e criação de acordos |
| `apps/api/src/modules/cobranca/` | Serviços de cobrança |
| `apps/api/src/modules/atendimento/` | Fluxo de atendimento humano |
| `apps/api/src/modules/mensagens/` | Processamento e agrupamento de mensagens |
| `apps/api/src/modules/configuracao/` | Configuração dos provedores de IA |
| `apps/api/src/erp/` | Cliente de integração com o ERP |

### Outros arquivos importantes

| Caminho | Conteúdo |
|---|---|
| `apps/web/src/chat/Chat.tsx` | Interface do chat do associado |
| `apps/web/src/painel/Atendimento.tsx` | Interface do painel de atendimento |
| `apps/web/src/painel/ConfiguracaoIa.tsx` | Tela de configuração da IA |
| `apps/web/src/painel/Metricas.tsx` | Tela de métricas |
| `evals/casos.ts` | Casos utilizados nas avaliações |
| `evals/rodar.ts` | Execução das avaliações |
| `evals/ultima-execucao.json` | Resultado da última execução |

## Documentos

- [DECISOES.md](DECISOES.md) — decisões técnicas e trade-offs.
- [EVALS.md](EVALS.md) — metodologia, resultados e análise das avaliações.
- [CORTES.md](CORTES.md) — funcionalidades não implementadas e riscos.
- [ia-log/README.md](ia-log/README.md) — como usei a IA e os erros dela.
- [ia-log/prompts.md](ia-log/prompts.md) — os pedidos originais.
- [apps/erp-sim/README.md](apps/erp-sim/README.md) — documentação do simulador do ERP.
