# Autoatendimento de cobrança

Chatbot de cobrança e autoatendimento para associados, com passagem para atendente humano.

Stack: React, Node.js + TypeScript e PostgreSQL. PDF e dados são fictícios.

## Como rodar

Precisa de Node.js 22+ e do Docker aberto.

```bash
git clone https://github.com/PoxaPonto/teste_growth.git
cd teste_growth
npm install
npm run setup
npm start
```

O `setup` gera o `.env`, sobe o banco e mostra as senhas do atendente e do administrador. Se você já tinha uma versão anterior, rode `npm run setup` de novo: ele mantém os dados e cria os usuários novos do banco. Depois, abra http://127.0.0.1:5173/admin, entre como administrador e cadastre o provedor, o modelo e a chave da IA.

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

Conversas sem mensagem há 90 dias e comprovantes com mais de 30 são apagados sozinhos. Para mudar, defina `GUARDAR_CONVERSAS_DIAS` e `GUARDAR_COMPROVANTES_DIAS` no `.env`.

### Provedores de IA

OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Mistral e DeepSeek. **Outra API** aceita qualquer serviço público que use o formato Chat Completions da OpenAI com ferramentas. **Salvar e testar** faz uma chamada real e explica o erro, se houver.

Só o Gemini foi testado com chave de verdade.

## Avaliar o agente

```bash
npm run eval
```

Usa a IA cadastrada na tela de configuração. Detalhes e último resultado em [EVALS.md](EVALS.md).

## Estrutura

| Pasta | O que é |
|---|---|
| `apps/api` | Backend, monólito modular: regras, agente e integração com o ERP |
| `apps/erp-sim` | [Simulador do ERP](apps/erp-sim/README.md), em processo separado |
| `evals` | Casos de avaliação e o programa que os executa |
| `apps/web` | Chat do associado, painel do atendente e configuração |

## Documentos

- [DECISOES.md](DECISOES.md)
- [EVALS.md](EVALS.md)
- [CORTES.md](CORTES.md)
