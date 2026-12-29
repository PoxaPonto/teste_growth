-- Propostas e acordos. Valores em centavos; associado_id e o id no ERP.
CREATE TABLE atendimento.acordos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  associado_id integer NOT NULL,
  boletos integer[] NOT NULL CHECK (cardinality(boletos) > 0),
  total integer NOT NULL CHECK (total > 0),
  entrada integer NOT NULL CHECK (entrada > 0),
  parcelas integer[] NOT NULL CHECK (cardinality(parcelas) BETWEEN 1 AND 3),
  -- Os juros sao diarios: a proposta so vale no dia em que foi calculada.
  calculado_em date NOT NULL,
  -- incerto: o ERP nao respondeu e nao sabemos se gravou.
  estado text NOT NULL DEFAULT 'proposta'
    CHECK (estado IN ('proposta', 'enviando', 'criado', 'incerto', 'recusado', 'encerrado')),
  erp_acordo_id integer,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (estado <> 'criado' OR erp_acordo_id IS NOT NULL)
);

-- Garante no banco um unico acordo em andamento por associado, mesmo com dois cliques juntos.
CREATE UNIQUE INDEX acordo_ativo_unico ON atendimento.acordos (associado_id)
  WHERE estado IN ('enviando', 'criado', 'incerto');
