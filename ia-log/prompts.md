# Prompts principais

Prompts usados com a IA (Claude Code) neste projeto, com o texto original.

## Auditoria de segurança (29/12/2026)

```text
Você é um auditor de segurança. Parta do princípio de que qualquer coisa que roda no navegador pode ser lida e alterada pelo usuário. Quero uma auditoria completa e um plano de correção.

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
```
