-- Um usuario do banco por processo, sem poder de administrador. Quem migra continua sendo o dono.
-- Usuarios valem para o servidor inteiro, entao podem ja existir ou estar sendo criados por outro teste.
DO $$
DECLARE nome text;
BEGIN
  FOREACH nome IN ARRAY ARRAY['growth_api', 'growth_erp'] LOOP
    BEGIN
      -- Sem senha nao entra: `npm run migrate` define a senha a partir do .env.
      EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', nome);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END LOOP;
END $$;

-- A API le e escreve no que e dela e nao enxerga o ERP. So chega a ele por HTTP.
GRANT USAGE ON SCHEMA atendimento TO growth_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA atendimento TO growth_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA atendimento GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO growth_api;

-- O ERP e dono das proprias tabelas (o simulador as recria) e nao enxerga o atendimento.
GRANT USAGE ON SCHEMA erp TO growth_erp;
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'erp' LOOP
    EXECUTE format('ALTER TABLE erp.%I OWNER TO growth_erp', t.tablename);
  END LOOP;
END $$;
