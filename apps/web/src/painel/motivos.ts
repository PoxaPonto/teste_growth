/** Titulo e orientacao de cada motivo de passagem. */
export const MOTIVOS: Record<string, [string, string]> = {
  sinistro: ['Acidente, roubo ou furto', 'Já foi orientado a ligar para o 0800 em até 48 horas.'],
  verificacao_bloqueada: ['Identidade não confirmada', 'Errou os dados 3 vezes. Pode não ser o titular: confirme a identidade antes de informar qualquer dado.'],
  acordo_incerto: ['Acordo sem confirmação', 'O ERP não respondeu ao registro. Confira no ERP se o acordo existe antes de fazer outro.'],
  atraso_acima_do_limite: ['Mais de 90 dias de atraso', 'Quer negociar, e o acordo precisa de análise.'],
  demora: ['Consulta demorou demais', 'O pedido não foi concluído pelo assistente.'],
  falha_tecnica: ['Falha do assistente', 'O pedido não foi concluído pelo assistente.'],
  conversa_longa: ['Conversa longa', 'Muitas mensagens sem resolver.'],
  pedido_do_associado: ['Pediu um atendente', ''],
  desconto_ou_excecao: ['Pediu desconto ou exceção', 'O assistente não informou nenhuma condição especial.'],
  contestacao_de_valor: ['Discorda do valor', 'Confira os valores com ele.'],
  reclamacao: ['Reclamação', 'Está insatisfeito com o atendimento.'],
  comprovante: ['Comprovante para conferir', 'O pagamento ainda não aparece no ERP. A baixa é feita pelo financeiro.'],
  terceiro: ['Não é o titular', 'Quem escreve disse não ser o titular. Não informe dados dele.'],
  outro_assunto: ['Outro assunto', 'O pedido não é de cobrança.'],
}
