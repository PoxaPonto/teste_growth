-- Tabelas do ERP simulado. Valores em centavos.
CREATE TABLE erp.associados (
  id integer PRIMARY KEY,
  nome text NOT NULL,
  cpf char(11) NOT NULL UNIQUE,
  data_nascimento date NOT NULL,
  telefone text NOT NULL,
  email text NOT NULL
);

CREATE TABLE erp.veiculos (
  placa text PRIMARY KEY,
  associado_id integer NOT NULL REFERENCES erp.associados ON DELETE CASCADE,
  modelo text NOT NULL
);
CREATE INDEX ON erp.veiculos (associado_id);

CREATE TABLE erp.boletos (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  associado_id integer NOT NULL REFERENCES erp.associados ON DELETE CASCADE,
  placa text NOT NULL REFERENCES erp.veiculos,
  competencia char(7) NOT NULL,
  vencimento date NOT NULL,
  valor_centavos integer NOT NULL CHECK (valor_centavos > 0),
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'pago', 'cancelado'))
);
CREATE INDEX ON erp.boletos (associado_id, status);

-- O pagamento so fica visivel quando chega a data de compensacao.
CREATE TABLE erp.pagamentos (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  boleto_id integer NOT NULL REFERENCES erp.boletos ON DELETE CASCADE,
  valor_centavos integer NOT NULL,
  pago_em date NOT NULL,
  compensado_em date NOT NULL
);
CREATE INDEX ON erp.pagamentos (boleto_id);

CREATE TABLE erp.segundas_vias (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  boleto_id integer NOT NULL REFERENCES erp.boletos ON DELETE CASCADE,
  linha_digitavel text NOT NULL,
  novo_vencimento date NOT NULL,
  criada_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON erp.segundas_vias (boleto_id);

CREATE TABLE erp.acordos (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  associado_id integer NOT NULL REFERENCES erp.associados ON DELETE CASCADE,
  boletos integer[] NOT NULL,
  entrada_centavos integer NOT NULL,
  parcelas jsonb NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON erp.acordos (associado_id);
