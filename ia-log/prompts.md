# Prompts principais

Texto original, em ordem, sem correção. Mensagens curtas, como "sim" e "pode continuar", ficaram de fora. Ferramenta: Claude Code.

## 1. Análise do teste com vários agentes

27/12/2026, 22:49

````text
claude leia o Teste-Tecnico-Desenvolvedor-de-Sistemas-sem-nome-e-numero e use o agente orquestrado e me diga qual seria a melhor forma de fazer isso seguindo os requisitos
````

## 2. Divisão em etapas

27/12/2026, 23:05

````text
se fomos dividir o projeto em etapas como ficaria?
````

## 3. Decisões e regras antes de codar

28/12/2026, 21:42

````text
´´okay vou dizer algumas coisas e algumas decisoes mas n comece a fazer nada ainda e n temos 24h pra fazer termos apenas essa noite a api
  apenas ler e o beckend é o motor primeira coisa algumas decisoes: a arquitetura vai ser monolito modular, sobre as analise de requisitos
  2° via do boleto manter é uma operação simples, consultar de divida manter tambem´´ continue esse pront primeiro antes de codar queroe estabelcer algumas coisas coloque o resto da analise de requisito quem vai codar via ser o claude code ele ja tem o contexto faça apenas o promt do q eu falei n de tudo


# Antes de começar: alinhamento de decisões e requisitos

**IMPORTANTE: NÃO COMECE A CODIFICAR AINDA.**

Quero primeiro estabelecer as decisões de arquitetura, regras de negócio e prioridades do projeto. Neste momento, apenas leia, analise e organize as decisões abaixo. Não crie arquivos, não instale dependências e não faça alterações no projeto até eu autorizar.

Outra informação importante: **não temos 24 horas para desenvolver. Temos apenas esta noite.** Portanto, precisamos trabalhar com um escopo realista, priorizando os fluxos essenciais e evitando complexidade desnecessária.

Você já possui o contexto do teste técnico. Considere estas decisões como a base inicial do projeto.

## 1. Arquitetura

A arquitetura escolhida será **Monólito Modular**.

Quero um único backend, mas organizado em módulos com responsabilidades bem definidas. Não quero microsserviços neste projeto, pois isso adicionaria complexidade desnecessária considerando o prazo.

A estrutura deve permitir separar responsabilidades como:
- Autenticação e identificação do associado.
- Atendimento e conversas.
- Mensagens.
- Agente de IA.
- Cobrança e boletos.
- Parcelamentos e acordos.
- Integração com o ERP.
- Transferência para atendimento humano.

## 2. Responsabilidade da API e do backend

O backend será o motor principal do sistema.

A IA não será responsável por tomar decisões de negócio. Ela será responsável por entender as mensagens, identificar intenções e conduzir a conversa.

O backend será responsável pelas regras de negócio, validações, cálculos, permissões e execução das operações.

A integração com o ERP deve respeitar os endpoints e contratos fornecidos no teste. As consultas devem buscar informações reais no simulador, e qualquer operação que altere dados só poderá ser executada após validações do backend.

**Princípio principal: a IA entende o que precisa ser feito; o backend decide se pode ser feito e executa com segurança.**

## 3. Análise dos requisitos funcionais

### 3.1. Segunda via de boleto — MANTER

É um fluxo simples e importante para o objetivo do sistema.

O associado poderá solicitar a segunda via de um boleto em aberto.

O backend deverá:
- Identificar e validar o associado; e o atendimento so poderar continuar após a verificação com cpf e depois data de nascimento após a verificação responder com o nome dele. 
- Consultar os boletos em aberto.
- Permitir selecionar o boleto correto, considerando que um associado pode possuir mais de um veículo.
- Solicitar a segunda via ao ERP.
- Retornar a linha digitável e o link do PDF.

### 3.2. Consulta de dívida — MANTER

Também será um dos fluxos principais.

O associado poderá consultar seus débitos em aberto e os respectivos valores atualizados.

O backend deverá consultar o ERP para obter:
- Valor original.
- Multa.
- Juros.
- Valor total atualizado.
- Data do cálculo.

**Os cálculos não devem ficar sob responsabilidade da IA.** A IA apenas apresenta os valores retornados pelo backend.

### 3.3. Parcelamento de dívida — MANTER COM VALIDAÇÕES

O parcelamento será implementado, mas todas as regras devem ser validadas pelo backend.

Considerar a política de 2026, vigente a partir de 01/03/2026:
- Até 4 parcelas.
- Entrada mínima de 30% do valor atualizado.
- Valor mínimo de R$ 100 por parcela.
- Não permitir novo parcelamento quando existir acordo anterior em andamento.

Existe uma divergência entre a política de 2025, a política de 2026 e o FAQ. Vamos considerar a política de 2026 por ser a mais recente e possuir data de vigência explícita.

O fluxo deverá apresentar as condições ao associado e solicitar confirmação explícita antes de criar o acordo no ERP.

A IA não poderá inventar condições, calcular valores por conta própria ou criar acordos sem autorização.

### 3.4. Baixa de boleto por comprovante — NÃO AUTOMATIZAR

Não vamos permitir que a IA dê baixa automaticamente em um boleto apenas porque o associado enviou uma imagem de comprovante.

Um comprovante enviado pelo usuário não garante que o pagamento foi realmente compensado.

O fluxo deverá:
- Receber o comprovante.
- Consultar os pagamentos identificados no ERP.
- Verificar se o pagamento já foi compensado.
- Caso não seja identificado, explicar que a compensação pode levar até 2 dias úteis.
- Se necessário, encaminhar o atendimento para um humano.

O endpoint de baixa do ERP é destinado ao setor financeiro. Portanto, não deve ser utilizado livremente pelo agente.

### 3.5. Nunca deixar o associado sem resposta — MANTER COM RESSALVAS

O sistema deve sempre fornecer algum retorno ao associado.

Entretanto, isso não significa que a IA deve inventar respostas quando não souber resolver uma situação.

Quando não conseguir responder com segurança, deverá:
- Informar que não conseguiu concluir a solicitação.
- Explicar brevemente o motivo, quando possível.
- Oferecer encaminhamento para um atendente humano.
- Preservar o histórico e o contexto da conversa.
- Isso também conta para quando sistema estiver fora do ar.

### 3.6. Identificação apenas por CPF — NÃO CONSIDERAR SUFICIENTE

Não considero seguro permitir acesso a informações financeiras apenas com o CPF.

O CPF será utilizado para localizar o cadastro, mas será necessária uma segunda etapa de validação antes de apresentar informações pessoais ou financeiras.

A autenticação deve ser simples para o associado como data de nascimento. irei argumenta em decisão.mb
### 3.7. Transferência para atendimento humano — MANTER

O sistema deverá permitir que o associado seja encaminhado para um atendente humano quando:
- A IA não conseguir resolver a solicitação.
- Existir alguma inconsistência nos dados.
- O associado solicitar atendimento humano.
- A situação exigir análise financeira ou administrativa.
- O agente identificar uma situação sensível ou fora das regras.
- A consulta demorar mais que 2 minutos.

O atendente deverá receber o histórico da conversa e o contexto necessário para continuar o atendimento.

### 3.8. Área do associado e painel do atendente — MANTER

O projeto deverá contemplar:

**Área do associado**
- Interface de chat responsiva.
- Envio e recebimento de mensagens.
- Histórico da conversa.
- Retorno das solicitações realizadas.

**Painel do atendente**
- Visualização dos atendimentos encaminhados.
- Acesso ao histórico da conversa.
- Identificação do motivo do encaminhamento.
- Possibilidade de continuar o atendimento.

Não precisamos criar um sistema administrativo completo. O objetivo é entregar uma versão funcional e objetiva desses dois ambientes.

### 3.9. WhatsApp e outros canais — NÃO IMPLEMENTAR AGORA

O teste informa que não é necessário integrar com WhatsApp ou qualquer serviço de mensageria.

Vamos desenvolver pensando na possibilidade de outros canais no futuro, mas sem gastar tempo implementando integrações que não são necessárias para a entrega.

## 4. Prioridade de desenvolvimento

Considerando que temos apenas esta noite, precisamos priorizar o funcionamento real dos fluxos.

A prioridade inicial será:

1. Estrutura do backend e integração com o simulador do ERP.
2. Identificação e validação do associado.
3. Consulta de boletos e valores atualizados.
4. Emissão da segunda via.
5. Parcelamento com validação das regras e confirmação.
6. Integração do agente de IA com as ferramentas do backend.
7. Histórico de conversas e transferência para humano.
8. Interface do associado e painel do atendente.
9. Testes dos principais cenários e documentação das decisões.

Essa ordem é uma referência inicial. Antes de começar, quero avaliar com você se existe alguma dependência técnica que justifique mudar a sequência.

## 5. Regras que não podem ser quebradas

- A IA não calcula valores financeiros.
- A IA não decide se um associado está elegível para parcelamento.
- A IA não pode executar operações financeiras sem validação do backend.
- O CPF sozinho não autoriza acesso a informações financeiras.
- Um comprovante enviado não significa que o pagamento foi compensado.
- Nenhuma falha do ERP deve resultar em valores inventados.
- Nenhuma regra de negocio fica no frontend.
- Nenhuma operação que possa criar duplicidade deve ser repetida sem controle de idempotência.
- O associado nunca deve ficar sem retorno, mesmo quando o sistema não conseguir resolver a solicitação.

## 6. O que quero de você neste momento

Por enquanto, apenas analise essas decisões junto com o contexto do teste.

Quero que você:
1. Identifique se existe alguma contradição entre essas decisões e os requisitos do teste.
2. Aponte possíveis riscos ou decisões que ainda precisam ser definidas.
3. Avalie se a prioridade de desenvolvimento faz sentido para o prazo de uma noite.
4. Sugira cortes de escopo que não prejudiquem os principais critérios de avaliação.
5. Ajude a estabelecer uma estrutura técnica simples e organizada.
6.Coloque as decisões em DECISOES.md apenas o começo para eu msm preencher cada coisa la dentro
7. e o ia-log/ deixe para uma das ultimas coisas
8. o banco de dados deve ser pqueno 10 usuários é o suficiente 
9. tbm deve ter a tela de congiuração das apis.

**Não comece a implementação. Não crie arquivos nem altere o código.**

Vamos primeiro fechar as decisões e só depois autorizar o desenvolvimento.

repositório:https://github.com/PoxaPonto/teste_growth.git
````

## 4. Evals, proteções e respostas às dúvidas

28/12/2026, 21:53

````text
os evals n ficam de fora o login do painel voce pode coloca em cortes.mb e tbm o sistema deve ter proteção contra 

Ataque ou abuso    Como eu protegeria
Prompt injection    Instruções enviadas pelo usuário não podem alterar as regras do agente. O modelo deve seguir instruções do sistema e não executar comandos arbitrários.
Acesso indevido a dados    CPF sozinho não comprova identidade. Exigiria uma segunda validação antes de mostrar boletos, valores ou informações pessoais.
Fraude em comprovantes    O agente não pode dar baixa em boleto só porque recebeu uma imagem. Deve consultar os pagamentos no ERP ou encaminhar para um atendente.
Uso indevido de ferramentas    O agente só pode acessar ferramentas previamente autorizadas. Operações financeiras exigem validação no backend e confirmação do usuário.
Repetição de requisições    Utilizaria idempotência para evitar criar dois acordos ou executar a mesma operação várias vezes por causa de reenvios.
Acesso não autorizado ao painel    Autenticação, controle de permissões e separação entre atendentes e administradores.
Tentativas excessivas    Limite de requisições por usuário e mecanismos contra tentativas automatizadas.

 o atendimento so pode começar a pos a verificação sim ate 4x inclui a entrada Mais de 90 dias de atraso: mostrar a dívida, mas mandar o acordo para um humano? sim 4. sim guarda a imagem 5. sim consigo cria a chave. No final case sobre tempo a gente coloca mais cosias e deixe o frontend quando for ser feito com tema escuro e bonito
````

## 5. Login simples e branch de integração

28/12/2026, 21:56

````text
oq seria esse login simples? e vc pode criar um branch chama integrassao no github validar dps q estiver la e ai sim manda pra main
````

## 6. Início e PDF fictício

28/12/2026, 21:58

````text
okay faça o github https://github.com/PoxaPonto/teste_growth.git. de acordo com pdf o fluxo de teste acaba quando chega no atendente? o bot deve enviar o pdf da fatura msm q seja ficticio apenas pra provar q ele envia
````

## 7. Contexto e arquitetura no DECISOES.md

28/12/2026, 22:12

````text
nas decisoes.mb coloque o contexto e tbm tem q por a arquitetura e deixa mais legivel ta meio bagunçado
````

## 8. Bloqueio leva ao atendente

28/12/2026, 22:23

````text
apos bloqueio redimencioar para um atendente e pode seguir para parte 4 e na esqueça dos comits cada parte é importante
````

## 9. Tela de configuração da IA

28/12/2026, 22:33

````text
pod eir pra etapa 5, mas preciso ligar a ia ent o campo de configuração deve parece tbm pra eu conseguir por e vc fazer os testes
````

## 10. Primeiro teste com a IA de verdade

28/12/2026, 22:43

````text
coloquei a api  e aagr? teste e dps prosiga pra proxima etapa
````

## 11. Identificação no chat, dados para o avaliador e outras IAs

28/12/2026, 23:32

````text
antes de irmos pra parte final a parte de digitar o cpf e data de nacimento deve ser no chat ja n um campo de preencher, segundo deve ter a lista do lado tipo uma colinha pro avaliador conseguir testa ele precisa saber o cpfs nome e etc e na aprte de configurção deve ter os oustros serviso para q ele consgia testa qualquer api q ele queira planege antes de fazer isso
````

## 12. Revisão do que falta

29/12/2026, 00:10

````text
agora analise todo o projeto e me diga oq falta e oq esta em cortes.md q seria legal por, mas n code nada antes
````

## 13. Um commit por item e envio ao GitHub

29/12/2026, 00:16

````text
antes de mais nada ta faltando vc mandar todos os commit pro github cada coisa q fizemos deve ter um commit dedicadao e as decisoes eu ja preenchi o d5 vc pode preencher e mande os evals.md o cortes.mb eu msm faço o ia-log/ deixe por ultimo dps  me devolvar novamente oq vc colocaria do cortes.md
````

## 14. Quatro itens do CORTES.md, um por vez

29/12/2026, 00:19

````text
abra novamente meu vs codee pode colocar os itens 1 2 3 e 4 um por vez e teste 1 antes de ir pro 2 vice e versa
````

## 15. Só acrescentar nos documentos

29/12/2026, 00:33

````text
atualize o cortes.md e decisoes.md tbm mas altere oq ja esta escrito la apenas adicione oq falta me mande aqui oq vc colocou em ambos
````

## 16. Envio para a main e testes que faltam

29/12/2026, 00:36

````text
pode jogar na main tudo q passou no teste, falta mais algum teste?
````

## 17. Auditoria de segurança

29/12/2026, 00:42

````text
antes de fazemos o ia-log/ primeiro rode esse prompt e regfistre na listra de prompt do ia-log/Você é um auditor de segurança. Parta do princípio de que qualquer coisa que roda no navegador pode ser lida e alterada pelo usuário. Quero uma auditoria completa e um plano de correção.

1. Regras de negócio no front: liste todo cálculo de preço, desconto, frete, permissão, papel de admin, limite de plano ou validação que só existe no cliente. Para cada um, mova a regra para o servidor (API route, server action, edge function) e faça o servidor recalcular tudo, ignorando valores vindos do cliente.
2. Segredos: procure chaves e tokens no código do front e em variáveis que vão para o navegador (NEXT_PUBLIC_, VITE_, EXPO_PUBLIC_ ou equivalente). Classifique cada uma como pública por design (ex.: publishable/anon key do Supabase, publishable key do Stripe) ou secreta (service_role/secret key, chaves de OpenAI, Stripe secret, tokens de terceiros). Toda secreta sai do front, vai para o servidor, e me diga quais eu preciso rotacionar porque já foram publicadas.
3. banco equivalente exposto por API:
   a. liste todas as tabelas dos schemas expostos e diga quais estão com RLS desligado;
   b. para cada policy existente, explique em português quem pode ler, inserir, alterar e apagar o quê;
   c. aponte policies permissivas demais, como USING (true), WITH CHECK (true) ou regras que não comparam com auth.uid();
   d. proponha policies mínimas: cada usuário só acessa as próprias linhas, e campos sensíveis (ex.: status de pagamento, papel, saldo) só mudam pelo servidor;
   e. confirme que a chave secreta (service_role) nunca é usada no navegador.
4. Gere um relatório final com: achado, risco (alto, médio, baixo), arquivo e linha, correção proposta.

Regras: primeiro só o relatório, sem alterar nada. Depois aplique as correções uma por vez, com migration separada para as policies, esperando meu OK em cada uma. Não desligue nenhuma proteção existente para "fazer funcionar".
````

## 18. Correções da auditoria

29/12/2026, 00:49

````text
pode fazer a ordem recomendada e dps fazer o teste pra saber se ta tudo funcionando perfeita mente e por ultimo fazer o ia-log/
````
