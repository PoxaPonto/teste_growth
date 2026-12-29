ALTER TABLE atendimento.conversas ADD COLUMN veiculos jsonb NOT NULL DEFAULT '[]';

-- Cartoes do chat (boleto, proposta de acordo). O conteudo vem do codigo, nunca da IA.
ALTER TABLE atendimento.mensagens ADD COLUMN anexo jsonb;

-- PDFs entregues pelo backend, que confere o dono antes de buscar no ERP.
CREATE TABLE atendimento.documentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  associado_id integer NOT NULL,
  boleto_id integer NOT NULL,
  url_origem text NOT NULL,
  linha_digitavel text NOT NULL,
  vencimento date NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON atendimento.documentos (associado_id, boleto_id);

ALTER TABLE atendimento.acordos ADD COLUMN conversa_id uuid REFERENCES atendimento.conversas ON DELETE SET NULL;
ALTER TABLE atendimento.acordos DROP CONSTRAINT acordos_estado_check;
-- expirado: proposta substituida, recusada pelo associado ou de um dia anterior.
ALTER TABLE atendimento.acordos ADD CONSTRAINT acordos_estado_check
  CHECK (estado IN ('proposta', 'expirado', 'enviando', 'criado', 'incerto', 'recusado', 'encerrado'));
