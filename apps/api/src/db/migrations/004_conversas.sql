CREATE TABLE atendimento.conversas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canal text NOT NULL DEFAULT 'web',
  -- So o hash do token da sessao; o token fica no cookie.
  token_hash bytea NOT NULL UNIQUE,
  modo text NOT NULL DEFAULT 'identificacao'
    CHECK (modo IN ('identificacao', 'bot', 'fila', 'humano', 'encerrada')),
  -- Preenchidos so depois da verificacao de identidade.
  associado_id integer,
  associado_nome text,
  verificada_em timestamptz,
  erros_identidade integer NOT NULL DEFAULT 0,
  -- CPF digitado por quem foi bloqueado: ajuda o atendente e nao prova nada.
  cpf_nao_verificado char(11),
  motivo_fila text,
  na_fila_desde timestamptz,
  -- Controle do processamento pelo bot.
  pendente_desde timestamptz,
  processar_em timestamptz,
  lease_token uuid,
  lease_ate timestamptz,
  ultima_atividade timestamptz NOT NULL DEFAULT now(),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CHECK ((associado_id IS NULL) = (verificada_em IS NULL)),
  CHECK (modo <> 'bot' OR associado_id IS NOT NULL)
);
CREATE INDEX ON atendimento.conversas (processar_em) WHERE processar_em IS NOT NULL;
CREATE INDEX ON atendimento.conversas (na_fila_desde) WHERE modo IN ('fila', 'humano');

CREATE TABLE atendimento.mensagens (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  conversa_id uuid NOT NULL REFERENCES atendimento.conversas ON DELETE CASCADE,
  autor text NOT NULL CHECK (autor IN ('associado', 'bot', 'atendente', 'sistema')),
  texto text NOT NULL,
  -- ID criado pelo cliente e mantido no reenvio.
  cliente_id uuid,
  processada_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversa_id, cliente_id)
);
CREATE INDEX ON atendimento.mensagens (conversa_id, id);
