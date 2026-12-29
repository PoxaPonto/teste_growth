-- Imagem enviada pelo associado. Serve so para o atendente conferir; nunca vai para a IA.
CREATE TABLE atendimento.comprovantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversa_id uuid NOT NULL REFERENCES atendimento.conversas ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('image/png', 'image/jpeg', 'image/webp')),
  dados bytea NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON atendimento.comprovantes (conversa_id);
