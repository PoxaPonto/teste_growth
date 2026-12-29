# Cortes

O que ficou de fora por falta de tempo, em ordem de prioridade, e o risco de cada corte em produção.

| # | Corte | Risco em produção |
|---|---|---|
| 1 | Login completo do painel (usuário por atendente, recuperação de senha, segundo fator, auditoria). Há só uma senha por papel | Não dá para saber qual atendente fez o quê, e a senha é compartilhada |
| 2 | Medição com a chave de produção. Os evals só rodaram no Gemini gratuito; os outros provedores foram conferidos com um servidor simulado | Qualidade, latência e custo no modelo recomendado são estimativas |
| 3 | Consulta de acordos no ERP, que não tem esse endpoint | Um acordo feito fora do sistema não é detectado e pode haver um segundo |
| 4 | Limite global de chamadas ao ERP e limite de requisições por sessão | Em pico, o ERP pode cair, e celulares no mesmo IP podem ser bloqueados |
| 5 | Métricas e alertas. Há logs e o custo de cada resposta no banco | Um problema só é percebido quando alguém reclama |
| 6 | Prazo para apagar conversas e comprovantes | Dados pessoais ficam guardados sem limite |
| 7 | Teste de carga e base com 120 mil associados; o simulador usa 10 | Os gargalos foram calculados, não medidos |
| 8 | Aviso ao atendente (som ou notificação) e horário de atendimento | Alguém pode esperar na fila sem ninguém ver |
| 9 | Integração nativa com a Anthropic. Ela funciona pelo formato compatível com a OpenAI, que a própria Anthropic indica para testes, não para produção | Sem o cache de prompt da Anthropic e com menos garantia de estabilidade |
| 10 | Outros canais, como WhatsApp. O agente já não depende da tela | Só atende pela web |
| 11 | Leitura automática de comprovante e áudio | Mais trabalho para os atendentes |
| 12 | IA local (Ollama) e APIs fora do formato Chat Completions. A URL precisa ser pública e com HTTPS | Não dá para rodar com um modelo dentro da própria rede |
| 13 | Encerrar sozinha uma conversa abandonada na fila | Ela ocupa a fila até alguém encerrar, ou até ser apagada após 90 dias sem mensagem |
| 14 | Alertas automáticos, por e-mail ou mensagem, quando algo sai do limite | Alguém precisa abrir a tela de métricas para perceber |
| 15 | Horário de atendimento | De madrugada, a pessoa espera na fila sem saber que não há ninguém |
| 16 | Limites divididos entre vários processos. Hoje eles são contados na memória de cada um | Com mais de um processo, o total de chamadas ao ERP aumenta |
| 17 | Atendente devolver a conversa ao bot ou enviar a 2ª via pelo painel | O atendente precisa usar o ERP para mandar o boleto |
| 18 | Senha entre a API e o ERP. O simulador só atende na própria máquina | Se o ERP ficasse acessível pela rede, qualquer um poderia consultar dados e dar baixa em boletos |
| 19 | Servidor de produção para as telas. Hoje elas rodam no servidor de desenvolvimento do Vite | O código-fonte fica visível. A versão compilada já funciona, mas falta publicá-la com HTTPS |
| 20 | Integração com a Responses API da OpenAI. Modelos como `gpt-6-astra` e `gpt-6.1-sol` só aceitam ferramentas por ela | Não dá para usar esses modelos. Os econômicos, como o `gpt-6-luna`, usam o formato atual |
| 21 | Conversação por áudio com o chatbot. Permitir que o associado envie mensagens de voz e receba respostas faladas, além do chat tradicional | Usuários que preferem ou precisam utilizar comunicação por voz ficam limitados à digitação, reduzindo as possibilidades de acessibilidade e usabilidade |
| 22 | Identidade visual própria do sistema. Desenvolvimento de uma identidade visual exclusiva, incluindo logotipo, paleta de cores, tipografia, ícones e componentes padronizados | O sistema pode transmitir uma aparência genérica e pouco profissional, prejudicando a experiência do usuário, o reconhecimento da marca e a percepção de confiabilidade |
| 23 | Notificações de vencimento de boletos. Envio automático de lembretes aos associados antes do vencimento e avisos sobre boletos vencidos | O associado pode esquecer de pagar o boleto, gerando atrasos, inadimplência e aumento da demanda no atendimento |
| 24 | Notificações e comunicados automáticos via WhatsApp e e-mail. Permitir o envio de avisos sobre pagamentos, atualizações, pendências, acordos e informações importantes | Os associados podem não receber informações importantes em tempo hábil, aumentando a necessidade de atendimento manual e dificultando a comunicação com a base |

## Cortes que entraram depois

Parte da lista acima foi feita no fim. O que mudou em cada um:

| # | O que entrou | O que continua de fora |
|---|---|---|
| 4 | Teto de 20 chamadas ao ERP por processo e limite de requisições por conversa | Dividir os limites entre processos (nº 16) |
| 5 | Tela de métricas, com aviso quando tempo ou custo passa do limite | Alertas automáticos (nº 14) |
| 6 | Conversas apagadas após 90 dias e comprovantes após 30 | Validar esses prazos com a associação |
| 8 | Som, contador e destaque de mensagem sem resposta | Horário de atendimento (nº 15) |
