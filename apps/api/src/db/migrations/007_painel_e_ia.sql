CREATE TABLE atendimento.sessoes_painel (
  token_hash bytea PRIMARY KEY,
  papel text NOT NULL CHECK (papel IN ('atendente', 'admin')),
  expira_em timestamptz NOT NULL
);

-- Uma unica configuracao de IA. A chave so existe aqui cifrada.
CREATE TABLE atendimento.config_ia (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provedor text NOT NULL,
  modelo text NOT NULL,
  chave_cifrada bytea NOT NULL,
  chave_final text NOT NULL,
  atualizada_em timestamptz NOT NULL DEFAULT now()
);
