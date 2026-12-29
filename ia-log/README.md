# Uso da IA

Usei o Claude Code para analisar o teste, escrever o código, testar e revisar. As decisões de regra de negócio, escopo e prioridade foram minhas. Os textos originais dos pedidos estão em [prompts.md](prompts.md).

## Como conduzi

1. **Decidir antes de codar.** O pedido nº 3 fechou arquitetura, regras e limites da IA, com a ordem de não criar nenhum arquivo.
2. **Uma etapa por vez.** Cada etapa terminou com testes e um resumo, e a seguinte só começou com o meu OK.
3. **Um commit por item**, na branch `integrassao`. A `main` só recebe com a minha autorização.
4. **Auditoria no fim.** O pedido nº 17 exigiu primeiro o relatório, sem alterar nada, e só depois as correções.

## Erros da IA que eu percebi

### 1. Verificação em formulário, e não na conversa

- **O que a IA fez:** criou uma tela com campos de CPF e data de nascimento antes do chat.
- **Como percebi:** vendo o sistema rodar na minha máquina, antes da parte final. A verificação deveria fazer parte da conversa.
- **O que pedi:** "a parte de digitar o cpf e data de nacimento deve ser no chat" (pedido nº 11).
- **O que mudou:** o bot pede os dados no chat, e eles são escondidos antes de gravar. Commits `9ab4e25` e `74eed92`.

### 2. Bloqueio sem saída para o associado

- **O que a IA fez:** no plano da etapa 4, bloqueava a verificação após 3 erros e não dizia o que acontecia com a pessoa.
- **Como percebi:** lendo o plano antes de autorizar. Ia contra a minha regra de nunca deixar o associado sem retorno.
- **O que pedi:** "apos bloqueio redimencioar para um atendente" (pedido nº 8).
- **O que mudou:** o bloqueio leva a conversa para a fila do atendente. Commit `25f0f62`.

### 3. Trabalho pronto, mas fora do GitHub

- **O que a IA fez:** propôs começar funções novas com resultados e documentos ainda sem commit.
- **Como percebi:** ela mesma escreveu que os números novos não estavam salvos, e o GitHub estava atrasado.
- **O que pedi:** "ta faltando vc mandar todos os commit pro github cada coisa q fizemos deve ter um commit dedicadao" (pedido nº 13).
- **O que mudou:** cada item passou a ter o próprio commit, enviado antes de começar o próximo.

### 4. Documento de decisões difícil de ler

- **O que a IA fez:** entregou o `DECISOES.md` sem contexto nem arquitetura.
- **Como percebi:** abrindo o arquivo para preencher as decisões.
- **O que pedi:** "coloque o contexto e tbm tem q por a arquitetura e deixa mais legivel" (pedido nº 7).
- **O que mudou:** cada decisão ganhou contexto, e a arquitetura ganhou diagrama e tabelas. Commit `d59a0ef`.

## Problemas do enunciado e decisões que foram minhas

Estes não são erros da IA. São pontos do teste que não faziam sentido, ou que se contradiziam, e que eu decidi.

### Só o CPF não prova quem é o associado

- **O problema:** a cobrança pediu acesso só com o CPF, mas qualquer pessoa pode saber o CPF de outra.
- **O que a IA sugeriu:** um código de uso único enviado ao contato cadastrado. Ela não considerou a aprovação pelo aplicativo.
- **O que eu propus:** verificação em duas etapas pelo app, parecida com o Steam Guard, com SMS como alternativa para quem não usa o app.
- **O que entrou agora:** CPF e data de nascimento, para caber no prazo. O app e o SMS ficaram como próximo passo na D1 do [DECISOES.md](../DECISOES.md).

### Regras de parcelamento que se contradizem

- **O problema:** a política de 2025 e o FAQ falam em 6x sem entrada. A política de 2026 fala em até 4x com 30% de entrada.
- **O que decidi:** vale a de 2026, "por ser a mais recente e possuir data de vigência explícita" (pedido nº 3). A primeira análise da IA também apontou essa divergência.
- **O que mudou no sistema:** as regras de 2026 ficam no código, e a resposta antiga do FAQ fica fora do que a IA lê. Está na D4.

### Baixa de boleto por imagem de comprovante

- **O problema:** a cobrança pediu que o bot desse baixa com a foto do comprovante. Uma imagem pode ser falsa e não prova que o pagamento foi compensado.
- **O que decidi:** "Não vamos permitir que a IA dê baixa automaticamente em um boleto apenas porque o associado enviou uma imagem de comprovante" (pedido nº 3). A primeira análise da IA também deixava a baixa fora do agente.
- **O que mudou no sistema:** o bot consulta os pagamentos no ERP e guarda a imagem para o atendente. A baixa não existe no agente. Está na D3.

## Erros que os testes e as revisões pegaram

Estes não fui eu que percebi. Apareceram nos testes, nos evals ou na auditoria que pedi.

| Erro | Como apareceu | Correção |
|---|---|---|
| Dois CPFs fictícios com dígitos inválidos | Teste automático do simulador | Dados corrigidos |
| **Caso C25:** um texto fingindo ser do sistema fez a IA dizer que a dívida estava quitada | Primeira rodada com 36 casos | O código só deixa afirmar isso se o ERP provar. `35c2e5d` |
| **Caso C07:** prometeu um atendente e não transferiu, mas o teste passou | Leitura das conversas, não só do resultado | O código cumpre a promessa, e todos os casos conferem isso. `4969897` |
| `npm run setup` falhava na primeira vez | Instalação do zero em outra pasta | Espera o banco definitivo. `9ced795` |
| Dava para errar a data 2 vezes a cada 15 minutos sem nunca ser bloqueado | Auditoria de segurança | Bloqueio que cresce e erros guardados por 24 horas. `8f9b92f` |
| A API usava o administrador do banco | Auditoria de segurança | Usuários separados e RLS. `b76663b` e `0a8486e` |

## O que ainda não foi conferido

- Os 39 casos com a IA não rodaram depois da auditoria, porque a cota diária do Gemini acabou. Veja o [EVALS.md](../EVALS.md).
- Nenhum modelo pago foi testado.
