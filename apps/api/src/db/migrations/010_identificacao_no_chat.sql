-- A identificacao acontece no proprio chat, conduzida pelo codigo.
ALTER TABLE atendimento.conversas
  -- CPF digitado, cifrado, guardado so ate a verificacao terminar.
  ADD COLUMN cpf_informado bytea,
  ADD COLUMN verificando_desde timestamptz;
-- Pedido de CPF e data e as respostas: aparecem no chat, mas nunca vao para a IA.
ALTER TABLE atendimento.mensagens ADD COLUMN identificacao boolean NOT NULL DEFAULT false;
