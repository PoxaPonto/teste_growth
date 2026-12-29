-- Seguranca por linha (RLS). Segunda barreira: mesmo que uma consulta esqueca o filtro, o banco
-- nao entrega nem altera linha de outra pessoa.
--   growth_chat       rotas do associado; so a conversa em `app.conversa_id`
--   growth_atendente  painel; so conversas que passaram para humano
--   growth_api        servidor: identificacao, agente, acordos, metricas e limpeza
-- Os dois primeiros nao fazem login: a API assume o papel dentro de cada transacao (db/papeis.ts).
DO $$
DECLARE nome text;
BEGIN
  FOREACH nome IN ARRAY ARRAY['growth_chat', 'growth_atendente'] LOOP
    BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS', nome);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
    BEGIN
      -- Sem heranca: a API precisa assumir o papel de proposito.
      EXECUTE format('GRANT %I TO growth_api WITH INHERIT FALSE, SET TRUE', nome);
    -- Outro banco do mesmo servidor pode estar dando o mesmo papel agora.
    EXCEPTION WHEN unique_violation OR internal_error THEN NULL;
    END;
  END LOOP;
END $$;

-- Tabela sem policy para um papel fica fechada para ele. O servidor atende todas as conversas.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'atendimento' LOOP
    EXECUTE format('ALTER TABLE atendimento.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    EXECUTE format('CREATE POLICY servidor ON atendimento.%I TO growth_api USING (true) WITH CHECK (true)', t.tablename);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA atendimento TO growth_chat, growth_atendente;

-- Sem valor definido, devolve nulo, e nenhuma linha aparece.
CREATE FUNCTION atendimento.conversa_atual() RETURNS uuid LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.conversa_id', true), '')::uuid;

-- Chat: le a propria conversa e escreve como associado. Nao muda modo, identidade nem acordo.
GRANT SELECT (id, modo, associado_id, pendente_desde) ON atendimento.conversas TO growth_chat;
GRANT UPDATE (ultima_atividade, pendente_desde, processar_em) ON atendimento.conversas TO growth_chat;
GRANT SELECT, INSERT ON atendimento.mensagens, atendimento.comprovantes TO growth_chat;
GRANT SELECT ON atendimento.acordos, atendimento.documentos TO growth_chat;

CREATE POLICY chat_le ON atendimento.conversas FOR SELECT TO growth_chat USING (id = atendimento.conversa_atual());
CREATE POLICY chat_agenda ON atendimento.conversas FOR UPDATE TO growth_chat USING (id = atendimento.conversa_atual());
CREATE POLICY chat_le ON atendimento.mensagens FOR SELECT TO growth_chat USING (conversa_id = atendimento.conversa_atual());
CREATE POLICY chat_escreve ON atendimento.mensagens FOR INSERT TO growth_chat
  WITH CHECK (conversa_id = atendimento.conversa_atual() AND autor = 'associado' AND NOT identificacao);
CREATE POLICY chat_le ON atendimento.comprovantes FOR SELECT TO growth_chat USING (conversa_id = atendimento.conversa_atual());
CREATE POLICY chat_envia ON atendimento.comprovantes FOR INSERT TO growth_chat WITH CHECK (conversa_id = atendimento.conversa_atual());
CREATE POLICY chat_le ON atendimento.acordos FOR SELECT TO growth_chat USING (conversa_id = atendimento.conversa_atual());
CREATE POLICY chat_le ON atendimento.documentos FOR SELECT TO growth_chat
  USING (associado_id = (SELECT c.associado_id FROM atendimento.conversas c WHERE c.id = atendimento.conversa_atual()));

-- Atendente: so o que passou para humano. As subconsultas em `conversas` ja obedecem a policy dela.
GRANT SELECT (id, canal, modo, motivo_fila, na_fila_desde, associado_id, associado_nome, verificada_em, cpf_nao_verificado, veiculos,
  ultima_atividade, criada_em) ON atendimento.conversas TO growth_atendente;
GRANT UPDATE (modo, ultima_atividade, cpf_informado, verificando_desde, pendente_desde, processar_em, lease_token, lease_ate)
  ON atendimento.conversas TO growth_atendente;
GRANT SELECT, INSERT ON atendimento.mensagens TO growth_atendente;
GRANT SELECT ON atendimento.comprovantes, atendimento.acordos TO growth_atendente;
GRANT UPDATE (estado, erp_acordo_id, atualizado_em) ON atendimento.acordos TO growth_atendente;

CREATE POLICY atendente_le ON atendimento.conversas FOR SELECT TO growth_atendente
  USING (motivo_fila IS NOT NULL AND modo IN ('fila', 'humano', 'encerrada'));
CREATE POLICY atendente_conduz ON atendimento.conversas FOR UPDATE TO growth_atendente
  USING (motivo_fila IS NOT NULL AND modo IN ('fila', 'humano')) WITH CHECK (modo IN ('humano', 'encerrada'));
CREATE POLICY atendente_le ON atendimento.mensagens FOR SELECT TO growth_atendente
  USING (conversa_id IN (SELECT id FROM atendimento.conversas));
CREATE POLICY atendente_escreve ON atendimento.mensagens FOR INSERT TO growth_atendente
  WITH CHECK (autor IN ('atendente', 'sistema') AND conversa_id IN (SELECT id FROM atendimento.conversas));
CREATE POLICY atendente_le ON atendimento.comprovantes FOR SELECT TO growth_atendente
  USING (conversa_id IN (SELECT id FROM atendimento.conversas));
CREATE POLICY atendente_le ON atendimento.acordos FOR SELECT TO growth_atendente
  USING (associado_id IN (SELECT c.associado_id FROM atendimento.conversas c));
-- Unica mudanca permitida: dizer se um acordo sem confirmacao existe mesmo no ERP.
CREATE POLICY atendente_resolve ON atendimento.acordos FOR UPDATE TO growth_atendente
  USING (estado = 'incerto') WITH CHECK (estado IN ('criado', 'recusado'));
