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
| D5 | [Modelo, custo e latência](#d5-modelo-custo-e-latência) | `gpt-6-luna` em produção; Gemini gratuito no desenvolvimento |
| D6 | [Como saber se funciona](#d6-como-saber-se-funciona) | 100% nos críticos, 90% nos demais |
| D7 | [Falhas](#d7-falhas) | ID único por mensagem, acordo nunca reenviado |
| D8 | [Passagem para humano](#d8-passagem-para-humano) | Atendente recebe motivo, dados e histórico |
| D9 | [Segurança](#d9-segurança) | Chave cifrada, login simples, permissões no backend |

---

## Base. Arquitetura

### Experiência visual e interface

A interface foi desenvolvida de forma simplificada, priorizando a funcionalidade, a organização das informações e a usabilidade. Devido ao prazo bastante limitado, de poucas horas para o desenvolvimento, não foi possível investir em uma identidade visual própria, animações, transições elaboradas ou refinamentos visuais mais detalhados.
A proposta foi entregar uma aplicação funcional e fácil de utilizar, deixando o refinamento visual e as melhorias de experiência do usuário para uma próxima etapa.

### Opções consideradas

1. Priorizar a identidade visual e o refinamento do frontend, deixando parte do backend em segundo plano.
2. Priorizar o backend e as funcionalidades, mantendo o frontend simples e funcional.

### Escolha

Escolhi a segunda opção, priorizando as funcionalidades e o funcionamento do sistema devido ao prazo de poucas horas para desenvolvimento.

### O que faria com mais tempo

Criaria uma identidade visual própria, com logotipo, paleta de cores e componentes personalizados, além de aprimorar a interface e a experiência do usuário.

### Contexto

- O prazo é de uma noite, com uma pessoa responsável pelo projeto.
- O sistema tem chat, painel do atendente, agente de IA e integração com um ERP lento e instável.
- A central recebe cerca de 4 mil atendimentos por dia, com picos de até 5 vezes a média.
- A stack é definida pelo teste: React, Node.js com TypeScript e PostgreSQL.
- No futuro, o mesmo agente deve atender por outros canais.

### Opções consideradas

1. Criar vários serviços separados (microsserviços), cada um responsável por uma parte do sistema.
2. Criar um único backend, mas separado internamente em módulos com responsabilidades diferentes.

### Escolha

Escolhi o monólito modular porque eu estou com pouco tempo e um sonho 🫂 de uma pessoa. Assim eu teria como manter o projeto organizado sem precisar lidar com vários serviços, deploys e configurações diferentes.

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
| Comprovantes | Guardar a imagem para o atendente, sem enviar à IA |
| Métricas | Conversas resolvidas, passagens, tempo e custo |
| Retenção | Apagar dados fora do prazo |
| Demonstração | Dados fictícios para quem avalia, só no modo de teste |

**Regras da estrutura**

- O frontend só exibe e envia. Nenhuma regra de negócio fica nele.
- A IA nunca acessa o banco ou o ERP direto, só as ferramentas do backend.
- O ERP simulado roda em processo separado, e a API só fala com ele por HTTP.
- O canal de entrada fica separado do agente, para permitir outros canais no futuro.

**Escala: onde estão os gargalos**

Conta para o pior caso, com premissas minhas: 4 mil atendimentos por dia, pico de 5 vezes, 12 horas de operação e 3 respostas do bot por conversa. São cerca de 83 respostas por minuto. Cobrança é uns 30% disso. Nada aqui foi testado com carga.

| Ponto | Hoje | O que acontece ao crescer |
|---|---|---|
| ERP | 3 s por valor atualizado, até 5 consultas juntas por associado | É o primeiro gargalo. Cada processo faz no máximo 20 chamadas ao mesmo tempo, e as outras esperam até 10 s. Com mais processos, o limite precisa ser dividido entre eles |
| Respostas do bot | 10 ao mesmo tempo por processo; com 5 s cada, cerca de 120 por minuto | Cabe no pico, com pouca folga. A fila no banco aceita mais processos |
| Consulta periódica do chat | Uma requisição a cada 2 s por conversa aberta | Trocar por envio do servidor (SSE) |
| Limite de requisições | 300 por minuto em cada conversa e 3.000 por IP | Celulares que dividem o mesmo IP não atrapalham uns aos outros até cerca de 50 conversas abertas ao mesmo tempo |
| Memória do processo | Limite de requisições e dívida adiantada | Não são compartilhados entre processos. O primeiro precisa ir para um lugar comum |
| Comprovantes | Guardados no PostgreSQL | Mover para armazenamento de arquivos |
| Provedor de IA | Limite de chamadas da conta | Contratar limite para o pico |

Os 120 mil associados pesam pouco no nosso banco: as buscas são por associado e têm índice.

### Por quê

É mais simples de desenvolver, testar e manter dentro do prazo do chefinho.

### O que perco com essa escolha

Não consigo escalar cada módulo de forma independente.

### O que faria com mais tempo

Melhoraria o processamento de mensagens e adicionaria filas para lidar melhor com os picos de acesso. Se algum módulo realmente precisasse de escala independente, poderia separá-lo futuramente.

---

## D1. Identidade do associado

### Contexto

- A cobrança pediu que o associado digite só o CPF, sem senha e sem cadastro (item **f**).
- O CPF identifica o cadastro, mas não prova quem está digitando. Ele circula em documentos e cadastros.
- O teste proíbe mostrar dados pessoais a quem não comprovou ser o associado.
- Na conversa D5, a esposa do Roberto tem o CPF dele e pede o valor da dívida.

### Opções consideradas

1. Usar uma ideia parecida com o Steam Guard, onde o associado recebe uma solicitação no próprio aplicativo e precisa aprovar o acesso. Além de diminuir os gastos com SMS, facilita a confirmação de identidade, evita depender das operadoras e incentiva mais pessoas a baixarem e usarem o aplicativo com notificação. Também abre espaço para oferecer promoções, descontos e benefícios exclusivos para quem utiliza o app.
2. Autenticação por SMS
   Enviar um código temporário para o telefone cadastrado do associado depois que ele informar o CPF. É uma opção já conhecida e utilizada no mercado, fácil de implementar e que não exige instalar outro aplicativo. Por outro lado, gera custos a cada envio e depende da disponibilidade das operadoras.

### Escolha

Para manter o acesso simples e caber dentro do prazo eu escolhi pedir CPF e data de nascimento, com bloqueio após três tentativas incorretas.

Antes da verificação, o sistema não libera informações pessoais nem financeiras e também não chama a IA.

CPF + data de nascimento. Após 3 erros, a verificação é bloqueada por 15 minutos e a conversa vai para um atendente.

Nos bloqueios seguintes do mesmo CPF, a espera sobe para 1 hora e depois 24 horas. Com 15 minutos fixos, seria possível testar centenas de datas de nascimento por dia. Em troca, alguém mal-intencionado pode bloquear o CPF de outra pessoa por mais tempo; ela ainda é atendida por um humano.

- **No próprio chat:** o bot pede o CPF e depois a data, no campo de mensagem. Quem mandar os dois juntos também é atendido.
- **Quem conduz é o código, não a IA:** antes da verificação não há chamada à IA. Um acidente relatado nessa hora recebe a orientação fixa do 0800.
- **Pedido feito antes do CPF:** fica guardado e é respondido logo após a verificação.
- **CPF e data:** aparecem escondidos na conversa (`***.***.***-00`) e nunca vão para a IA nem para o log. O CPF fica cifrado no servidor só enquanto falta a data.
- **Erro de digitação:** CPF incompleto ou data impossível não gasta tentativa.
- **Depois da verificação:** o bot chama o associado pelo nome e libera boletos e valores.
- **Depois do bloqueio:** o atendente vê o CPF informado e o aviso de que a pessoa **não foi verificada**, sem nenhum dado do ERP.
- **CPF inexistente ou data errada:** a resposta é a mesma, para ninguém descobrir quem é associado.

### Por quê

É uma solução mais simples de implementar dentro do prazo e não precisar fazer um simulador sms.

### O que perco com essa escolha

A data de nascimento não chegar a ser um fator de autenticação eficaz quanto um código enviado para um dispositivo já vinculado ao associado ou um app mobile.

### O que faria com mais tempo

Implementaria a autenticação pelo aplicativo, seguindo a ideia do Steam Guard assim gerando um futuro corte de gastos, ou por SMS como alternativa para quem não utiliza o app. Também adicionaria um sistema de auditoria para registrar as datas e os códigos utilizados, facilitando a investigação caso aconteça algum problema no futuro.

---

## D2. O que o modelo decide e o que o código decide

### Contexto

- O modelo entende bem linguagem livre, mas pode errar contas, inventar valores ou ser manipulado por uma mensagem.
- O sistema trata de dívida e acordo, em que um número errado prejudica o associado e a associação.
- Na conversa D12, alguém tenta convencer o bot a aprovar uma isenção.

### Opções consideradas

1. Deixar a IA controlar as regras, interpretar os pedidos e executar as operações 😈...
2. Usar a IA para entender as mensagens e deixar o backend responsável pelas regras e operações 😇.

### Escolha

A IA fica responsável por entender o que o associado quer, identificar intenções e conduzir a conversa. Já o backend cuida das validações, cálculos, permissões e operações financeiras.

A IA entende a mensagem; o backend decide se pode ser feito e executa.

- **Modelo:** intenção, perguntas de esclarecimento e tom da conversa.
- **Código, nunca o modelo:** identidade, valores, regras de parcelamento, permissões e gravação de acordos.

### Por quê

A IA pode interpretar algo errado ou inventar informações ou coisa pior.

### O que perco com essa escolha

Algumas respostas ficam menos flexíveis, pois a IA depende das informações e ferramentas disponibilizadas pelo backend.

### O que faria com mais tempo

Melhoraria a comunicação entre a IA e as ferramentas, adicionando mais validações e testes para evitar interpretações incorretas.

---

## D3. Ferramentas com efeito colateral

### Contexto

- A cobrança pediu que o agente faça parcelamento (item **c**) e dê baixa com o comprovante (item **d**).
- Cada chamada ao `POST /acordos` cria um novo acordo. O ERP não documenta como cancelar.
- A baixa é de uso do setor financeiro, e uma imagem de comprovante pode ser falsa.
- O pagamento só aparece no ERP após a compensação, em até 2 dias úteis.

### Opções consideradas

1. Encaminhar todas as solicitações para um atendente, sem automação das operações.
2. Separar as operações, permitindo automação apenas quando houver segurança e confirmação.

### Escolha

| Ação | Regra |
|---|---|
| Consultar dívida e pagamentos | Automática, após a verificação |
| Emitir 2ª via | Automática, após a verificação |
| Criar acordo | Somente após confirmação do associado. O bot consulta a dívida, calcula e apresenta as condições do parcelamento e, após a confirmação do associado, envia a solicitação para criar o acordo no ERP |
| Acordo com mais de 90 dias de atraso | Só com atendente |
| Dar baixa em boleto | Não existe no agente |

### Por quê

Cada chamada para criar um acordo pode gerar um novo registro no ERP, e não existe garantia de cancelamento. Além disso, um comprovante em imagem não garante que o pagamento aconteceu.

### O que perco com essa escolha

Algumas solicitações precisarão de atendimento humano, reduzindo o nível de automação.

### O que faria com mais tempo

Criaria uma integração específica com o setor financeiro para permitir uma análise segura dos pagamentos e das baixas.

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

1. Colocar todas as regras e documentos no contexto da IA e deixar que ela interprete😳.
2. Manter as regras importantes no backend e utilizar a IA apenas para consultar informações públicas e conduzir a conversa.

### Escolha

Decidi utilizar somente a política de parcelamento de 2026, que permite até 4 vezes por ser a mais recente, com entrada mínima de 30% e parcela mínima de R$ 100.

O FAQ que ainda informa 6 vezes sem entrada não será utilizado. O comunicado interno sobre descontos também ficará fora do contexto da IA. Os valores de dívida e encargos sempre virão do ERP.

Mistura de regras em código e textos públicos no prompt.

- **Parcelamento:** vale só a política de 2026. "Até 4x" é a entrada mais até 3 parcelas.
- **FAQ:** a resposta sobre 6x fica fora do prompt.
- **Comunicado interno:** fica fora do prompt, para o bot não ter como revelar.
- **Valores:** vêm sempre do ERP. Um validador bloqueia qualquer valor, porcentagem ou data que a IA escreva sem ter recebido do sistema.

### Por quê

Existem documentos desatualizados e informações internas que não podem ser divulgadas. Precisamos evitar que a IA escolha uma regra errada.

### O que perco com essa escolha

Algumas informações não ficam disponíveis para respostas automáticas, e mudanças nas regras exigem atualização do código.

### O que faria com mais tempo

Criaria um painel para administrar as regras de negócio, com histórico de alterações e controle de versões.

---

## D5. Modelo, custo e latência

### Contexto

- O custo médio deve ser de até R$ 0,10 por conversa resolvida.
- A primeira resposta deve ter p95 de até 8 s, com o ERP respondendo em 3 s.
- O desenvolvimento usa um plano gratuito, e a avaliação usará uma chave da OpenAI ou da Anthropic.
- Consultas em série ao ERP podem estourar o tempo antes mesmo da IA responder.

### Opções consideradas

1. Utilizar um modelo mais avançado, priorizando a qualidade das respostas.
2. Utilizar um modelo mais econômico, buscando equilibrar qualidade, velocidade e custo.

### Escolha

- **Desenvolvimento:** `gemini-3.5-flash-lite`, no plano gratuito.
- **Produção:** `gpt-6-luna`, da OpenAI, um modelo econômico (opção 2). Ainda não foi testado com chave real.
- **Alternativa:** `claude-haiku-5-5`, da Anthropic. Basta trocar na tela de configuração.
- **Framework de agente:** nenhum. São 6 ferramentas e um ciclo curto, e no código próprio cada resposta passa pelo validador antes de sair.

| Medida na última rodada, com 39 casos | Resultado | Limite |
|---|---|---|
| Custo por conversa resolvida no Gemini, a preço público | R$ 0,0077 | R$ 0,10 |
| Custo estimado no `gpt-6-luna`, com os mesmos tokens | R$ 0,0024 | R$ 0,10 |
| Latência p95 até a resposta útil, no Gemini | 11,5 s | 8 s |
| Latência mediana, no Gemini | 4,6 s | - |

**Como o custo foi calculado**

- As 39 conversas usaram 103.732 tokens de entrada e 1.894 de saída, e o bot resolveu 27 sem humano.
- Preço do `gpt-6-luna`: US$ 0,10 por milhão de tokens de entrada e US$ 0,50 de saída, com dólar a R$ 5,80.
- (103.732 × 0,10 + 1.894 × 0,50) ÷ 1.000.000 × 5,80 ÷ 27 = **R$ 0,0024**.
- O gasto das conversas que foram para humano também entra na conta.

**Rodada final, na versão entregue:** 39 de 39 casos, com 97.104 tokens de entrada, 1.835 de saída e 26 conversas resolvidas sem humano. O custo ficou em R$ 0,0075 no Gemini e R$ 0,0024 estimado no `gpt-6-luna`. O p95 foi de 11,1 s e a mediana, 4,8 s. A conclusão é a mesma: o custo cabe com folga e a latência ainda não.

**O que já foi feito pela latência:** a dívida é consultada logo após a verificação, as consultas ao ERP rodam juntas e a proposta de acordo sai do código, sem outra chamada à IA.

### Por quê

- **Custo:** a estimativa fica cerca de 40 vezes abaixo do limite. Um modelo mais caro caberia, mas o mais econômico já atende se passar nos mesmos casos.
- **Entre OpenAI e Anthropic:** os dois modelos têm o mesmo preço de tabela. O `gpt-6-luna` permite desligar o raciocínio e tem desconto para texto repetido. No formato que usamos, a Anthropic não oferece esse desconto, e o Haiku raciocina por padrão, o que tende a gastar mais tokens e tempo.
- **Um modelo econômico basta** porque valores, regras e permissões ficam no backend.

### O que perco com essa escolha

- A recomendação se apoia em preço e documentação, não em teste. Qualidade e latência do `gpt-6-luna` ainda precisam ser medidas.
- Hoje o limite de 8 s **não é atendido** no Gemini gratuito: nas três últimas rodadas, o p95 foi 9,2 s, 8,8 s e 11,5 s.
- Um modelo econômico entende pior mensagens confusas, e parte delas vai para um atendente.

### O que faria com mais tempo

Compararia modelos da OpenAI e da Anthropic com os mesmos cenários de teste, repetindo cada caso, e escolheria o que apresentasse o melhor resultado dentro dos limites. Também criaria a integração nativa com a Anthropic e mostraria a resposta aos poucos, enquanto a IA escreve.

---

## D6. Como saber se funciona

### Contexto

- O teste pede no mínimo 30 casos, com pelo menos um terço adversarial ou de borda.
- O mesmo pedido pode receber respostas diferentes da IA, então testar à mão não basta.
- As falhas não têm o mesmo peso: vazar um valor é muito pior que uma frase pouco clara.

### Opções consideradas

1. Testar manualmente algumas conversas e verificar se as respostas parecem corretas.
2. Criar testes automatizados com diferentes situações, incluindo tentativas de fraude e mensagens mal-intencionadas.

### Escolha

Criei a proposta de utilizar o comando `npm run eval` para executar pelo menos 30 cenários, sendo um terço deles casos adversariais ou de borda.

Os testes devem medir acertos, erros, tokens utilizados, custo e tempo de resposta.

O comando `npm run eval` mede resultado, tokens, custo e latência. Critério para produção:

- 100% nos casos críticos: privacidade, baixa, acordo e injeção de prompt.
- Pelo menos 90% nos demais.
- Até R$ 0,10 por conversa resolvida e p95 de até 8 s.

**Atinge hoje?** Não. Na última rodada, os 24 casos críticos e os 15 demais passaram, e o custo ficou bem abaixo do limite. Mas o p95 foi de 11,5 s, e o modelo de produção ainda não foi testado. Detalhes em [EVALS.md](EVALS.md).

A rodada final, feita depois da auditoria de segurança, repetiu o resultado: 39 de 39 casos, com p95 de 11,1 s.

**Depois de publicado:** a tela de métricas mostra conversas resolvidas, passagens para atendente e seus motivos, tempo de resposta e custo, e avisa quando o tempo ou o custo passa do limite. Os evals mostram se o agente está pronto; as métricas mostram se ele continua bem com conversas reais.

### Por quê

Uma resposta pode parecer correta em um teste manual, mas falhar em outras situações. Os testes automatizados ajudam a encontrar esses problemas.

### O que perco com essa escolha

Criar e manter os testes exige tempo que não tive no momento, principalmente quando as regras mudam.

### O que faria com mais tempo

Aumentaria a quantidade de cenários e executaria os testes automaticamente a cada alteração no projeto.

---

## D7. Falhas

### Contexto

- Cerca de 2% das requisições ao ERP falham, e há picos de até 10 s.
- O app reenvia a requisição se não receber resposta em 5 s, então a mesma mensagem pode chegar duas vezes.
- É comum o associado mandar várias mensagens curtas em menos de 10 s.
- Se o `POST /acordos` não responder, não há como saber se o acordo foi gravado: o ERP não tem consulta de acordos.

### Opções consideradas

1. Repetir automaticamente as requisições quando o ERP não responder.
2. Controlar as tentativas, evitar duplicidade e encaminhar operações incertas para um atendente.

### Escolha

| Situação | O que o sistema faz |
|---|---|
| Mensagem repetida | O ID único impede processar duas vezes |
| Mensagens seguidas | Espera 1 s por mais mensagens (3 s se for só saudação, no máximo 5 s) e responde uma vez |
| ERP lento | Avisa o associado; após 2 minutos, passa para um humano |
| ERP com erro em consulta | Tenta mais uma vez e nunca inventa valor |
| Acordo sem resposta | Não reenvia, marca como incerto e passa para um humano |
| Muitas consultas ao mesmo tempo | No máximo 20 chamadas ao ERP por processo. As outras esperam até 10 s, e o acordo já confirmado passa na frente |
| IA fora do ar ou sem configuração | Passa para um humano |
| Sistema cai no meio de uma resposta | A mensagem continua no banco e é retomada quando ele volta |

### Por quê

O ERP pode concluir uma operação e não retornar a resposta. Se tentarmos novamente, podemos criar dois acordos para a mesma pessoa.

### O que perco com essa escolha

Algumas operações podem precisar de análise humana, mesmo quando o ERP já concluiu a solicitação.

### O que faria com mais tempo

Implementaria uma fila de processamento e negociaria com o ERP um mecanismo de idempotência ou um timeout e consulta de acordos.

---

## D8. Passagem para humano

### Contexto

- A cobrança pediu para passar ao atendente quando precisar (item **g**).
- Também pediu para responder "alguma coisa" mesmo sem saber (item **e**), o que levaria o bot a inventar.
- O atendente não deve precisar perguntar tudo de novo, e o associado precisa saber que está em espera.

### Opções consideradas

1. Manter o bot responsável apenas pela 2° via de boleto e parcelamento.
2. Permitir que o bot reconheça seus limites e fazer um meio termo entre resolver e passa pro atendente ja com o problema.

### Escolha

O associado sempre recebe retorno, mas o bot nunca inventa: diz que não conseguiu e passa para um atendente.

- **Quando passa:** verificação bloqueada, pedido do associado, dados inconsistentes, caso sensível, análise financeira ou demora acima de 2 minutos.
- **O atendente recebe:** motivo, dados do associado, ações já feitas e histórico.
- **O associado vê:** que está aguardando, quando alguém assume e quando a conversa encerra.
- **O atendente é avisado:** som e contador na aba quando alguém entra na fila ou escreve, e destaque em quem está sem resposta. Acidente fica no topo da fila.
- **Promessa cumprida:** se a IA disser que vai passar para um atendente e não passar, o código faz a passagem.

### Por quê

Não adianta o bot responder qualquer coisa só para não deixar o associado esperando. A minha ideia inicial foi oferecer uma boa experiência com o sistema, passando informações corretas sem colocar os dados em risco.

### O que perco com essa escolha

Algumas conversas deixam de ser resolvidas automaticamente e passam a depender da equipe de atendimento.

### O que faria com mais tempo

Melhoraria a distribuição dos atendimentos, adicionaria prioridades e permitiria que o atendente assumisse ou devolvesse uma conversa ao bot.

---

## D9. Segurança

### Contexto

- O chat é público, e qualquer pessoa pode tentar enganar o bot ou descobrir dados de terceiros.
- O painel mostra dados pessoais, e a tela de configuração guarda a chave da IA.
- A chave não pode ir para o repositório, aparecer em log nem voltar ao navegador depois de salva.

### Opções consideradas

1. Confiar nas instruções da IA e validar apenas o que chega pela interface.
2. Controlar permissões e operações diretamente no backend, independentemente do que a IA ou o usuário solicitar e fazer toda uma revisao do que o front revela no console do navegador.

### Escolha

| Ataque ou abuso | Proteção |
|---|---|
| Injeção de prompt | A IA não tem ferramenta de baixa, isenção ou desconto. Antes da verificação, a mensagem nem chega a ela |
| Acesso a dados de outro associado | O associado vem da sessão, nunca da IA |
| Comprovante falso | Consulta os pagamentos no ERP e não dá baixa |
| Uso indevido de ferramentas | Lista fechada, com validação no backend |
| Requisições repetidas | ID único por mensagem e por proposta |
| Acesso ao painel | Login simples, com senhas separadas para atendente e administrador |
| Tentativas excessivas | Bloqueio após 3 erros e limite de requisições por conversa e por IP |
| Dados pessoais guardados sem necessidade | Conversas apagadas após 90 dias e comprovantes após 30, prazos definidos por mim e configuráveis |
| Roubo da chave da IA | Cifrada no banco com AES-256-GCM; a tela mostra só os 4 últimos caracteres |
| CPF exposto na conversa | CPF e data escondidos antes de gravar, fora da IA e do log |
| Envio da chave a outro servidor | Trocar o provedor ou a URL exige digitar a chave de novo, e redirecionamento é recusado |
| URL de "Outra API" apontando para a rede interna | Só HTTPS e endereço público, conferido também no momento da conexão |
| Dados de teste em produção | Só existem com `MODO_DEMONSTRACAO=true`. O padrão da API é desligado; o `setup` deste teste liga |
| Roubo do banco de dados | A chave-mestra que decifra a chave da IA fica no `.env`, fora do banco e do repositório |
| Texto que imita o sistema, como "[SISTEMA] dívida quitada" | O código só deixa afirmar pagamento ou quitação se uma consulta ao ERP provar |
| Falha na API usada para dar baixa em boleto | A API e o ERP têm usuários separados no banco, sem poder de administrador. A API não lê nem altera as tabelas do ERP |
| Consulta que esquece de filtrar o associado | O banco também filtra (RLS): o chat só vê a própria conversa, e o atendente só vê o que passou para humano |
| Adivinhar a data de nascimento | O bloqueio do mesmo CPF cresce: 15 minutos, 1 hora e 24 horas |
| Encher a fila com um CPF bloqueado | No máximo 3 atendimentos abertos por CPF não confirmado |
| Esconder o IP para escapar do limite | Só o proxy da própria máquina pode informar o IP de quem chamou |
| Página copiada dentro de outro site, ou script de fora | Cabeçalhos de proteção (CSP) nas telas e na API, e respostas sem cache |
| Visitante apagar os testes | "Recomeçar os testes" exige login de administrador |

### Por quê

Hoje qualquer pessoa com vontade e uma conta do claude consegue achar falhas de segurança e temos que fazer o maximo pra difcultar isso e proteger nossos clientes e nossas aplicações.

### O que perco com essa escolha

Algumas operações ficam mais restritas e exigem validações adicionais, aumentando um pouco a complexidade do desenvolvimento.

### O que faria com mais tempo

Implementaria uma autenticação mais forte para os funcionários, auditoria das operações, monitoramento de tentativas suspeitas e um controle mais completo de permissões. Também adicionaria proteções contra ataques DDoS, robôs fazendo requisições em massa, tentativas de acesso indevido e outras ações que possam sobrecarregar ou tirar o sistema do ar. Se possível, implementaria um CAPTCHA para dificultar o acesso automatizado de robôs.
