export type Anexo =
  | { tipo: 'boleto'; documento_id: string; placa: string; competencia: string; valor: number; vencimento: string; linha_digitavel: string; sem_encargos: boolean }
  | { tipo: 'proposta'; acordo_id: string; total: number; entrada: number; parcelas: number[] }
  | { tipo: 'comprovante'; comprovante_id: string }

export interface Mensagem {
  id: number
  autor: 'associado' | 'bot' | 'atendente' | 'sistema'
  texto: string
  anexo: Anexo | null
  estado_acordo: string | null
  criada_em: string
}
export type Modo = 'identificacao' | 'bot' | 'fila' | 'humano' | 'encerrada'
