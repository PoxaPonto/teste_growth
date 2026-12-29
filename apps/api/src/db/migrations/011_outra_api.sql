-- URL base digitada pelo administrador. So existe quando o provedor e 'outra'.
ALTER TABLE atendimento.config_ia ADD COLUMN url_base text,
  ADD CONSTRAINT url_so_em_outra CHECK ((provedor = 'outra') = (url_base IS NOT NULL));
