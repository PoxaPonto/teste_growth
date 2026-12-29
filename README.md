# Autoatendimento de cobrança

Chatbot de cobrança e autoatendimento para associados, com passagem para atendente humano.

Stack: React, Node.js + TypeScript e PostgreSQL. **Em desenvolvimento.**

## Como rodar

Precisa de Node.js 22+ e do Docker aberto.

```bash
git clone -b integrassao https://github.com/PoxaPonto/teste_growth.git
cd teste_growth
npm install
npm run setup
npm start
```

O `setup` gera o `.env`, sobe o banco e mostra as senhas do atendente e do administrador. Depois, abra http://127.0.0.1:5173/admin, entre como administrador e cadastre o provedor, o modelo e a chave da IA.

| Tela | Endereço |
|---|---|
| Chat do associado | http://127.0.0.1:5173 |
| Painel do atendente | http://127.0.0.1:5173/atendente |
| Configuração da IA | http://127.0.0.1:5173/admin |

Para testar o chat, use os [CPFs fictícios](apps/erp-sim/README.md#associados-fictícios).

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
- [CORTES.md](CORTES.md)
