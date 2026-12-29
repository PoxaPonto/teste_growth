# Cortes

O que ficou de fora, em ordem de prioridade, e o risco de cada corte em produção.

| # | Corte | Risco em produção |
|---|---|---|
| 1 | Login completo do painel (usuário por atendente, recuperação de senha, segundo fator, auditoria). Há só uma senha por papel | Não dá para saber qual atendente fez o quê, e a senha é compartilhada |
| 2 | Consulta de acordos no ERP, que não tem esse endpoint | Um acordo feito fora do sistema não é detectado e pode haver um segundo |
| 3 | Base com 120 mil associados; o simulador usa 10 | Os gargalos de volume não são exercitados |
| 4 | Adaptador da Anthropic | A avaliação precisa de uma chave OpenAI |
| 5 | Leitura automática de comprovante e áudio | Mais trabalho para os atendentes |
