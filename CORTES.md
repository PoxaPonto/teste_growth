# Cortes

O que ficou de fora, em ordem de prioridade, e o risco de cada corte em produção.

| # | Corte | Risco em produção |
|---|---|---|
| 1 | Login completo do painel (usuário por atendente, recuperação de senha, segundo fator, auditoria). Há só uma senha por papel | Não dá para saber qual atendente fez o quê, e a senha é compartilhada |
| 2 | Medição com a chave de produção. Os evals só rodaram no Gemini gratuito | Qualidade, latência e custo no modelo recomendado são estimativas |
| 3 | Consulta de acordos no ERP, que não tem esse endpoint | Um acordo feito fora do sistema não é detectado e pode haver um segundo |
| 4 | Limite global de chamadas ao ERP e limite de requisições por sessão | Em pico, o ERP pode cair, e celulares no mesmo IP podem ser bloqueados |
| 5 | Métricas e alertas. Há logs e o custo de cada resposta no banco | Um problema só é percebido quando alguém reclama |
| 6 | Prazo para apagar conversas e comprovantes | Dados pessoais ficam guardados sem limite |
| 7 | Teste de carga e base com 120 mil associados; o simulador usa 10 | Os gargalos foram calculados, não medidos |
| 8 | Aviso ao atendente (som ou notificação) e horário de atendimento | Alguém pode esperar na fila sem ninguém ver |
| 9 | Adaptador da Anthropic | A avaliação precisa de uma chave OpenAI |
| 10 | Outros canais, como WhatsApp. O agente já não depende da tela | Só atende pela web |
| 11 | Leitura automática de comprovante e áudio | Mais trabalho para os atendentes |
