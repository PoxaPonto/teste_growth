-- Um registro por resposta da IA: custo, latencia e ferramentas usadas. Sem texto nem dados pessoais.
CREATE TABLE atendimento.turnos_ia (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  conversa_id uuid NOT NULL REFERENCES atendimento.conversas ON DELETE CASCADE,
  provedor text NOT NULL,
  modelo text NOT NULL,
  chamadas integer NOT NULL,
  tokens_entrada integer NOT NULL,
  tokens_cache integer NOT NULL,
  tokens_saida integer NOT NULL,
  ferramentas text[] NOT NULL,
  latencia_ia_ms integer NOT NULL,
  latencia_total_ms integer NOT NULL,
  -- valores_bloqueados: vezes em que o validador recusou o texto da IA.
  valores_bloqueados integer NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON atendimento.turnos_ia (conversa_id);
