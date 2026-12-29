-- Erros recentes por CPF, guardado como HMAC, exista ele no ERP ou nao.
CREATE TABLE atendimento.erros_cpf (
  cpf_hash bytea PRIMARY KEY,
  erros integer NOT NULL DEFAULT 0,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Resultado de cada tentativa: o reenvio da mesma requisicao nao conta como outro erro.
CREATE TABLE atendimento.tentativas_identidade (
  conversa_id uuid NOT NULL REFERENCES atendimento.conversas ON DELETE CASCADE,
  id uuid NOT NULL,
  resultado jsonb,
  criada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversa_id, id)
);
