import PDFDocument from 'pdfkit'

export interface DadosBoleto {
  nome: string
  placa: string
  modelo: string
  competencia: string
  vencimento: string
  valorCentavos: number
  linhaDigitavel: string
}

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (data: string) => data.split('-').reverse().join('/')

export function gerarPdf(b: DadosBoleto): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Segunda via do boleto' } })
  const partes: Buffer[] = []
  const pronto = new Promise<Buffer>((resolver, rejeitar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte))
    doc.on('end', () => resolver(Buffer.concat(partes)))
    doc.on('error', rejeitar)
  })

  doc.rect(50, 50, 495, 34).fill('#7f1d1d')
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12)
    .text('DOCUMENTO FICTÍCIO, SEM VALOR PARA PAGAMENTO', 50, 62, { width: 495, align: 'center' })

  doc.fillColor('#0f172a').fontSize(20).text('Segunda via do boleto', 50, 112)
  doc.font('Helvetica').fontSize(10).fillColor('#475569').text('Associação de Proteção Veicular (demonstração)')

  const campos: [string, string][] = [
    ['Associado', b.nome],
    ['Veículo', `${b.modelo} (${b.placa})`],
    ['Competência', b.competencia.split('-').reverse().join('/')],
    ['Vencimento', dataBr(b.vencimento)],
    ['Valor do documento', reais(b.valorCentavos)],
  ]
  campos.forEach(([rotulo, valor], i) => {
    const y = 175 + i * 42
    doc.fontSize(9).fillColor('#64748b').text(rotulo, 50, y)
    doc.fontSize(13).fillColor('#0f172a').text(valor, 50, y + 13)
    doc.moveTo(50, y + 34).lineTo(545, y + 34).strokeColor('#e2e8f0').stroke()
  })

  doc.fontSize(9).fillColor('#64748b').text('Linha digitável', 50, 400)
  doc.font('Courier-Bold').fontSize(12).fillColor('#0f172a').text(b.linhaDigitavel, 50, 414)
  doc.font('Helvetica').fontSize(9).fillColor('#64748b')
    .text('O valor do documento é o original da mensalidade, sem multa e juros por atraso.', 50, 450)
  doc.end()
  return pronto
}
