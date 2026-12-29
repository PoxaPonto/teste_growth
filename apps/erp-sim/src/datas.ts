// Datas de calendario no formato AAAA-MM-DD, sem hora, para nao errar o dia por fuso.
const DIA = 86_400_000
const paraMs = (data: string) => Date.parse(`${data}T00:00:00Z`)
const deMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const hoje = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

export const somarDias = (data: string, dias: number) => deMs(paraMs(data) + dias * DIA)

export const diasEntre = (inicio: string, fim: string) =>
  Math.round((paraMs(fim) - paraMs(inicio)) / DIA)

/** Soma meses mantendo o dia; se o mes de destino for mais curto, usa o ultimo dia dele. */
export function somarMeses(data: string, meses: number) {
  const [ano, mes, dia] = data.split('-').map(Number) as [number, number, number]
  const ultimoDia = new Date(Date.UTC(ano, mes + meses, 0)).getUTCDate()
  return deMs(Date.UTC(ano, mes - 1 + meses, Math.min(dia, ultimoDia)))
}
