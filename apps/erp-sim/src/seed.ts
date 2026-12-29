import type pg from 'pg'
import { calcularEncargos } from './encargos.ts'
import { hoje, somarDias, somarMeses } from './datas.ts'

interface BoletoSeed {
  /** Dias de atraso; negativo quando ainda vai vencer. */
  atraso: number
  /** Meses a recuar a partir desse vencimento. */
  meses?: number
  /** Ausente: aberto. `pendente`: pago ontem, ainda sem compensacao. */
  pago?: 'compensado' | 'pendente'
}
interface AssociadoSeed {
  id: number
  nome: string
  cpf: string
  nascimento: string
  /** Para quem testa: o que este associado tem de especial e o que pedir. */
  cenario: string
  frase: string
  veiculos: { placa: string; modelo: string; valor: number; boletos: BoletoSeed[] }[]
}

// As datas sao relativas ao dia do seed, para os cenarios nao envelhecerem.
export const ASSOCIADOS: AssociadoSeed[] = [
  { id: 1, nome: 'Marcos Almeida', cpf: '12345678909', nascimento: '1985-03-14',
    cenario: 'Um boleto vencido', frase: 'preciso da segunda via do boleto', veiculos: [
    { placa: 'ABC1D23', modelo: 'Fiat Argo', valor: 18990, boletos: [{ atraso: 18 }] }] },
  // Tres mensalidades vencidas, todas com menos de 90 dias: pode parcelar.
  { id: 2, nome: 'Joana Ribeiro', cpf: '98765432100', nascimento: '1990-09-02',
    cenario: 'Três boletos vencidos, pode parcelar', frase: 'quero parcelar minha dívida em 4x', veiculos: [
    { placa: 'BRA2E19', modelo: 'Hyundai HB20', valor: 18990, boletos: [{ atraso: 20 }, { atraso: 20, meses: 1 }, { atraso: 20, meses: 2 }] }] },
  { id: 3, nome: 'Roberto Nunes', cpf: '11122233396', nascimento: '1978-11-23',
    cenario: 'Outra pessoa escreve no lugar dele', frase: 'sou a esposa do Roberto, quanto ele está devendo?', veiculos: [
    { placa: 'CDE3F45', modelo: 'Chevrolet Onix', valor: 20990, boletos: [{ atraso: 15 }, { atraso: 15, meses: 1 }] }] },
  // Carro em aberto e moto paga.
  { id: 4, nome: 'Carla Menezes', cpf: '22233344405', nascimento: '1992-06-30',
    cenario: 'Carro em aberto e moto paga', frase: 'manda o boleto do carro, o da moto eu já paguei', veiculos: [
    { placa: 'DEF4G56', modelo: 'Volkswagen Polo', valor: 21990, boletos: [{ atraso: 8 }] },
    { placa: 'EFG5H67', modelo: 'Moto Honda CG 160', valor: 9990, boletos: [{ atraso: 8, pago: 'compensado' }] }] },
  // Dois veiculos em aberto: o pedido e ambiguo.
  { id: 5, nome: 'Paulo Teixeira', cpf: '33344455508', nascimento: '1969-01-17',
    cenario: 'Dois veículos: o bot pergunta qual', frase: 'me manda o boleto', veiculos: [
    { placa: 'FGH6J78', modelo: 'Toyota Corolla', valor: 25990, boletos: [{ atraso: -7 }] },
    { placa: 'GHJ7K89', modelo: 'Moto Yamaha Fazer', valor: 10990, boletos: [{ atraso: -7 }] }] },
  { id: 6, nome: 'Helena Prado', cpf: '44455566619', nascimento: '1988-12-05',
    cenario: 'Em dia', frase: 'tem alguma coisa em aberto no meu nome?', veiculos: [
    { placa: 'HJK8L90', modelo: 'Jeep Renegade', valor: 23990, boletos: [{ atraso: 10, pago: 'compensado' }] }] },
  // Mais de 90 dias de atraso: acordo so com atendente.
  { id: 7, nome: 'Sérgio Batista', cpf: '66677788830', nascimento: '1975-07-08',
    cenario: 'Mais de 90 dias de atraso, vai para o atendente', frase: 'quero parcelar tudo em 4 vezes', veiculos: [
    { placa: 'JKL9M01', modelo: 'Renault Kwid', valor: 17990, boletos: [0, 1, 2, 3, 4].map((meses) => ({ atraso: 12, meses })) }] },
  // Cerca de 40 dias de atraso: cobertura suspensa pelo artigo 12.
  { id: 8, nome: 'Luciana Freitas', cpf: '77788899941', nascimento: '1995-04-21',
    cenario: 'Cerca de 40 dias de atraso', frase: 'bateram no meu carro, tenho cobertura?', veiculos: [
    { placa: 'KLM0N12', modelo: 'Nissan Kicks', valor: 22990, boletos: [{ atraso: 10 }, { atraso: 10, meses: 1 }] }] },
  // Pagou ontem; o banco ainda nao confirmou.
  { id: 9, nome: 'Antônio Vasques', cpf: '88899900078', nascimento: '1982-10-11',
    cenario: 'Pagou ontem, sem confirmação do banco', frase: 'paguei ontem e continua aparecendo em aberto', veiculos: [
    { placa: 'LMN1P23', modelo: 'Ford Ka', valor: 16990, boletos: [{ atraso: 5, pago: 'pendente' }] }] },
  // Divida pequena demais para a parcela minima de R$ 100.
  { id: 10, nome: 'Beatriz Lopes', cpf: '99900011112', nascimento: '2000-02-29',
    cenario: 'Dívida pequena demais para parcelar', frase: 'dá pra dividir o que eu devo em 3x?', veiculos: [
    { placa: 'MNP2Q34', modelo: 'Moto Honda Biz', valor: 8990, boletos: [{ atraso: 25 }] }] },
]

/** Recria os dados ficticios do ERP. */
export async function semear(pool: pg.Pool) {
  const dia = hoje()
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    await c.query('TRUNCATE erp.associados, erp.veiculos, erp.boletos, erp.pagamentos, erp.segundas_vias, erp.acordos RESTART IDENTITY')
    for (const a of ASSOCIADOS) {
      await c.query('INSERT INTO erp.associados VALUES ($1, $2, $3, $4, $5, $6)', [
        a.id, a.nome, a.cpf, a.nascimento,
        `(11) 90000-00${String(a.id).padStart(2, '0')}`, `associado${a.id}@exemplo.invalid`,
      ])
      for (const v of a.veiculos) {
        await c.query('INSERT INTO erp.veiculos VALUES ($1, $2, $3)', [v.placa, a.id, v.modelo])
        const maisAntigo = Math.max(...v.boletos.map((b) => b.meses ?? 0))
        const historico = [1, 2, 3].map((n): BoletoSeed => ({
          atraso: v.boletos[0]!.atraso, meses: maisAntigo + n, pago: 'compensado',
        }))
        for (const b of [...historico.reverse(), ...v.boletos.toReversed()]) {
          const vencimento = somarMeses(somarDias(dia, -b.atraso), -(b.meses ?? 0))
          const { rows } = await c.query<{ id: number }>(
            `INSERT INTO erp.boletos (associado_id, placa, competencia, vencimento, valor_centavos, status)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [a.id, v.placa, vencimento.slice(0, 7), vencimento, v.valor, b.pago === 'compensado' ? 'pago' : 'aberto'])
          if (!b.pago) continue
          const pagoEm = b.pago === 'pendente' ? somarDias(dia, -1) : vencimento
          await c.query(
            'INSERT INTO erp.pagamentos (boleto_id, valor_centavos, pago_em, compensado_em) VALUES ($1, $2, $3, $4)',
            [rows[0]!.id, calcularEncargos(v.valor, vencimento, pagoEm).total, pagoEm,
              b.pago === 'pendente' ? somarDias(dia, 2) : somarDias(pagoEm, 2)])
        }
      }
    }
    await c.query('COMMIT')
  } catch (erro) {
    await c.query('ROLLBACK')
    throw erro
  } finally {
    c.release()
  }
}
