-- O bloqueio de um CPF fica mais longo a cada vez: 15 minutos, 1 hora e 24 horas.
ALTER TABLE atendimento.erros_cpf
  ADD COLUMN bloqueios integer NOT NULL DEFAULT 0,
  ADD COLUMN bloqueado_ate timestamptz;
