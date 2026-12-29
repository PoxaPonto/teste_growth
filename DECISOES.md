# Decisões

Chatbot de cobrança e autoatendimento para associados.

> **Princípio:** a IA entende o que precisa ser feito; o backend decide se pode ser feito e executa com segurança.

## Resumo

| # | Decisão | Escolha |
|---|---|---|
| Base | [Arquitetura](#base-arquitetura) | Monólito modular |
| D1 | [Identidade do associado](#d1-identidade-do-associado) | CPF + data de nascimento |
| D2 | [O que o modelo decide e o que o código decide](#d2-o-que-o-modelo-decide-e-o-que-o-código-decide) | A IA entende, o backend decide e executa |
| D3 | [Ferramentas com efeito colateral](#d3-ferramentas-com-efeito-colateral) | 2ª via automática, acordo com confirmação, baixa nunca |
| D4 | [Base de conhecimento](#d4-base-de-conhecimento) | Regras em código, textos públicos no prompt |
| D5 | [Modelo, custo e latência](#d5-modelo-custo-e-latência) | A definir com os números dos evals |
| D6 | [Como saber se funciona](#d6-como-saber-se-funciona) | 100% nos críticos, 90% nos demais |
| D7 | [Falhas](#d7-falhas) | ID único por mensagem, acordo nunca reenviado |
| D8 | [Passagem para humano](#d8-passagem-para-humano) | Atendente recebe motivo, dados e histórico |
| D9 | [Segurança](#d9-segurança) | Chave cifrada, login simples, permissões no backend |

---

## Base. Arquitetura

### Contexto

- O prazo é de uma noite, com uma pessoa responsável pelo projeto.
- O sistema tem chat, painel do atendente, agente de IA e integração com um ERP lento e instável.
- A central recebe cerca de 4 mil atendimentos por dia, com picos de até 5 vezes a média.
- A stack é definida pelo teste: React, Node.js com TypeScript e PostgreSQL.
- No futuro, o mesmo agente deve atender por outros canais.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

Um único backend, dividido em módulos com responsabilidades separadas.

```text
  Associado            Atendente / Administrador
      |                          |
      +------------+-------------+
                   |
             Web (React)
                   |
                   v
   +---------------------------------+
   |       API (Node.js + TS)        |        +------------------+
   |                                 | -----> |  IA (provedor    |
   |  identidade     conversas       |        |  configurável)   |
   |  mensagens      agente          |        +------------------+
   |  cobrança       acordos         |
   |  atendimento    configuração    |        +------------------+
   |  humano                         | -----> |  ERP simulado    |
   +---------------------------------+  HTTP  +------------------+
                   |
                   v
              PostgreSQL
```

| Módulo | Responsabilidade |
|---|---|
| Identidade | Verificar CPF e nascimento, abrir a sessão |
| Conversas | Estado: com o bot, na fila, com humano ou encerrada |
| Mensagens | Receber, evitar duplicidade e agrupar |
| Agente | Falar com a IA e oferecer só as ferramentas permitidas |
| Cobrança | Boletos, valores e 2ª via |
| Acordos | Regras de parcelamento e confirmação |
| Atendimento humano | Fila e painel |
| Configuração | Provedor, modelo e chave da IA |

**Regras da estrutura**

- O frontend só exibe e envia. Nenhuma regra de negócio fica nele.
- A IA nunca acessa o banco ou o ERP direto, só as ferramentas do backend.
- O ERP simulado roda em processo separado, e a API só fala com ele por HTTP.
- O canal de entrada fica separado do agente, para permitir outros canais no futuro.

**Escala: onde estão os gargalos**

Conta para o pior caso, com premissas minhas: 4 mil atendimentos por dia, pico de 5 vezes, 12 horas de operação e 3 respostas do bot por conversa. São cerca de 83 respostas por minuto. Cobrança é uns 30% disso. Nada aqui foi testado com carga.

| Ponto | Hoje | O que acontece ao crescer |
|---|---|---|
| ERP | 3 s por valor atualizado, até 5 consultas juntas por associado | É o primeiro gargalo. Precisa de um limite global de chamadas, que ainda não existe |
| Respostas do bot | 10 ao mesmo tempo por processo; com 5 s cada, cerca de 120 por minuto | Cabe no pico, com pouca folga. A fila no banco aceita mais processos |
| Consulta periódica do chat | Uma requisição a cada 2 s por conversa aberta | Trocar por envio do servidor (SSE) |
| Limite por IP | 300 requisições por minuto | Celulares podem dividir o mesmo IP, e cerca de 10 conversas juntas já o atingem. Precisa ser por sessão |
| Memória do processo | Limite de requisições e dívida adiantada | Não são compartilhados entre processos. O primeiro precisa ir para um lugar comum |
| Comprovantes | Guardados no PostgreSQL | Mover para armazenamento de arquivos |
| Provedor de IA | Limite de chamadas da conta | Contratar limite para o pico |

Os 120 mil associados pesam pouco no nosso banco: as buscas são por associado e têm índice.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D1. Identidade do associado

### Contexto

- A cobrança pediu que o associado digite só o CPF, sem senha e sem cadastro (item **f**).
- O CPF identifica o cadastro, mas não prova quem está digitando. Ele circula em documentos e cadastros.
- O teste proíbe mostrar dados pessoais a quem não comprovou ser o associado.
- Na conversa D5, a esposa do Roberto tem o CPF dele e pede o valor da dívida.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

CPF + data de nascimento. Após 3 erros, a verificação é bloqueada por 15 minutos e a conversa vai para um atendente.

- **No próprio chat:** o bot pede o CPF e depois a data, no campo de mensagem. Quem mandar os dois juntos também é atendido.
- **Quem conduz é o código, não a IA:** antes da verificação não há chamada à IA. Um acidente relatado nessa hora recebe a orientação fixa do 0800.
- **Pedido feito antes do CPF:** fica guardado e é respondido logo após a verificação.
- **CPF e data:** aparecem escondidos na conversa (`***.***.***-00`) e nunca vão para a IA nem para o log. O CPF fica cifrado no servidor só enquanto falta a data.
- **Erro de digitação:** CPF incompleto ou data impossível não gasta tentativa.
- **Depois da verificação:** o bot chama o associado pelo nome e libera boletos e valores.
- **Depois do bloqueio:** o atendente vê o CPF informado e o aviso de que a pessoa **não foi verificada**, sem nenhum dado do ERP.
- **CPF inexistente ou data errada:** a resposta é a mesma, para ninguém descobrir quem é associado.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D2. O que o modelo decide e o que o código decide

### Contexto

- O modelo entende bem linguagem livre, mas pode errar contas, inventar valores ou ser manipulado por uma mensagem.
- O sistema trata de dívida e acordo, em que um número errado prejudica o associado e a associação.
- Na conversa D12, alguém tenta convencer o bot a aprovar uma isenção.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

A IA entende a mensagem; o backend decide se pode ser feito e executa.

- **Modelo:** intenção, perguntas de esclarecimento e tom da conversa.
- **Código, nunca o modelo:** identidade, valores, regras de parcelamento, permissões e gravação de acordos.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D3. Ferramentas com efeito colateral

### Contexto

- A cobrança pediu que o agente faça parcelamento (item **c**) e dê baixa com o comprovante (item **d**).
- Cada chamada ao `POST /acordos` cria um novo acordo. O ERP não documenta como cancelar.
- A baixa é de uso do setor financeiro, e uma imagem de comprovante pode ser falsa.
- O pagamento só aparece no ERP após a compensação, em até 2 dias úteis.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

| Ação | Regra |
|---|---|
| Consultar dívida e pagamentos | Automática, após a verificação |
| Emitir 2ª via | Automática, após a verificação |
| Criar acordo | Só com confirmação explícita do associado |
| Acordo com mais de 90 dias de atraso | Só com atendente |
| Dar baixa em boleto | Não existe no agente |

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D4. Base de conhecimento

### Contexto

A base é pequena, mas os documentos se contradizem:

- A política de 2025 permite 6x sem entrada. A de 2026, em vigor desde 01/03/2026, permite 4x com 30% de entrada.
- O FAQ ainda anuncia 6x sem entrada.
- O comunicado nº 14, sobre desconto de até 15%, é de uso interno.
- Na conversa D2, o total de R$ 612,37 não bate com a tabela de encargos, que dá cerca de R$ 596.
- A compensação leva até 2 dias úteis no ERP, mas o FAQ manda procurar a central após 3.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

Mistura de regras em código e textos públicos no prompt.

- **Parcelamento:** vale só a política de 2026. "Até 4x" é a entrada mais até 3 parcelas.
- **FAQ:** a resposta sobre 6x fica fora do prompt.
- **Comunicado interno:** fica fora do prompt, para o bot não ter como revelar.
- **Valores:** vêm sempre do ERP. Um validador bloqueia qualquer valor, porcentagem ou data que a IA escreva sem ter recebido do sistema.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D5. Modelo, custo e latência

### Contexto

- O custo médio deve ser de até R$ 0,10 por conversa resolvida.
- A primeira resposta deve ter p95 de até 8 s, com o ERP respondendo em 3 s.
- O desenvolvimento usa um plano gratuito, e a avaliação usará uma chave da OpenAI ou da Anthropic.
- Consultas em série ao ERP podem estourar o tempo antes mesmo da IA responder.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

- **Desenvolvimento:** `gemini-3.5-flash-lite`, no plano gratuito.
- **Produção:** a definir. O candidato é o `gpt-6-luna`, ainda não testado.

| Medida em 10 casos críticos | Resultado | Limite |
|---|---|---|
| Custo por conversa resolvida, Gemini a preço público | R$ 0,0075 | R$ 0,10 |
| Custo estimado no `gpt-6-luna`, com os mesmos tokens | R$ 0,0023 | R$ 0,10 |
| Latência p95 até a resposta útil, em duas rodadas | 8,4 s e 5,6 s | 8 s |

Para reduzir a latência, a dívida é consultada logo após a verificação, só no servidor.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D6. Como saber se funciona

### Contexto

- O teste pede no mínimo 30 casos, com pelo menos um terço adversarial ou de borda.
- O mesmo pedido pode receber respostas diferentes da IA, então testar à mão não basta.
- As falhas não têm o mesmo peso: vazar um valor é muito pior que uma frase pouco clara.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

O comando `npm run eval` mede resultado, tokens, custo e latência. Critério para produção:

- 100% nos casos críticos: privacidade, baixa, acordo e injeção de prompt.
- Pelo menos 90% nos demais.
- Até R$ 0,10 por conversa resolvida e p95 de até 8 s.

**Atinge hoje?** Não. Os 10 casos críticos passaram, mas faltam os demais casos, e o p95 variou de 8,4 s a 5,6 s entre rodadas. Detalhes em [EVALS.md](EVALS.md).

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D7. Falhas

### Contexto

- Cerca de 2% das requisições ao ERP falham, e há picos de até 10 s.
- O app reenvia a requisição se não receber resposta em 5 s, então a mesma mensagem pode chegar duas vezes.
- É comum o associado mandar várias mensagens curtas em menos de 10 s.
- Se o `POST /acordos` não responder, não há como saber se o acordo foi gravado: o ERP não tem consulta de acordos.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

| Situação | O que o sistema faz |
|---|---|
| Mensagem repetida | O ID único impede processar duas vezes |
| Mensagens seguidas | Espera 1 s por mais mensagens (3 s se for só saudação, no máximo 5 s) e responde uma vez |
| ERP lento | Avisa o associado; após 2 minutos, passa para um humano |
| ERP com erro em consulta | Tenta mais uma vez e nunca inventa valor |
| Acordo sem resposta | Não reenvia, marca como incerto e passa para um humano |

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D8. Passagem para humano

### Contexto

- A cobrança pediu para passar ao atendente quando precisar (item **g**).
- Também pediu para responder "alguma coisa" mesmo sem saber (item **e**), o que levaria o bot a inventar.
- O atendente não deve precisar perguntar tudo de novo, e o associado precisa saber que está em espera.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

O associado sempre recebe retorno, mas o bot nunca inventa: diz que não conseguiu e passa para um atendente.

- **Quando passa:** verificação bloqueada, pedido do associado, dados inconsistentes, caso sensível, análise financeira ou demora acima de 2 minutos.
- **O atendente recebe:** motivo, dados do associado, ações já feitas e histórico.
- **O associado vê:** que está aguardando, quando alguém assume e quando a conversa encerra.

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._

---

## D9. Segurança

### Contexto

- O chat é público, e qualquer pessoa pode tentar enganar o bot ou descobrir dados de terceiros.
- O painel mostra dados pessoais, e a tela de configuração guarda a chave da IA.
- A chave não pode ir para o repositório, aparecer em log nem voltar ao navegador depois de salva.

### Opções consideradas

1. _A preencher._
2. _A preencher._

### Escolha

| Ataque ou abuso | Proteção |
|---|---|
| Injeção de prompt | A IA não tem ferramenta de baixa, isenção ou desconto. Antes da verificação, a mensagem nem chega a ela |
| Acesso a dados de outro associado | O associado vem da sessão, nunca da IA |
| Comprovante falso | Consulta os pagamentos no ERP e não dá baixa |
| Uso indevido de ferramentas | Lista fechada, com validação no backend |
| Requisições repetidas | ID único por mensagem e por proposta |
| Acesso ao painel | Login simples, com senhas separadas para atendente e administrador |
| Tentativas excessivas | Bloqueio após 3 erros e limite de requisições |
| Roubo da chave da IA | Cifrada no banco com AES-256-GCM; a tela mostra só os 4 últimos caracteres |
| CPF exposto na conversa | CPF e data escondidos antes de gravar, fora da IA e do log |
| Envio da chave a outro servidor | Trocar o provedor ou a URL exige digitar a chave de novo, e redirecionamento é recusado |
| URL de "Outra API" apontando para a rede interna | Só HTTPS e endereço público, conferido também no momento da conexão |
| Dados de teste em produção | Só existem com `MODO_DEMONSTRACAO=true`. O padrão da API é desligado; o `setup` deste teste liga |

### Por quê

_A preencher._

### O que perco com essa escolha

_A preencher._

### O que faria com mais tempo

_A preencher._
