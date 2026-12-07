const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

const decimalFormatter = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 2,
})

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})

export type TaxDocumentKind = 'CPF' | 'CNPJ'

export function formatDate(value: unknown): string {
  if (value == null || value === '') return 'N/D'
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'N/D' : dateFormatter.format(value)
  }
  if (typeof value !== 'string') return String(value)

  const isoDate = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value)
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date)
}

export function formatMonth(value: unknown): string {
  if (typeof value !== 'string') return formatDate(value)
  const month = /^(\d{4})-(\d{2})$/.exec(value)
  return month ? `${month[2]}/${month[1]}` : formatDate(value)
}

export function formatCurrencyBRL(value: number | string | null | undefined): string {
  if (value == null || value === '') return 'N/D'
  const amount = Number(value)
  return Number.isFinite(amount) ? brlFormatter.format(amount) : 'N/D'
}

export function formatCurrencyInputValue(value: unknown): string {
  if (value == null || value === '') return ''
  const amount = Number(value)
  return Number.isFinite(amount) ? brlFormatter.format(amount) : ''
}

export function parseCurrencyInput(value: string): number | null {
  const digits = value.replace(/\D/g, '')
  return digits ? Number(digits) / 100 : null
}

export function formatPercentage(value: number | string | null | undefined): string {
  if (value == null || value === '') return 'N/D'
  const amount = Number(value)
  return Number.isFinite(amount) ? `${decimalFormatter.format(amount)}%` : 'N/D'
}

export function formatPercentageInputValue(value: unknown): string {
  if (value == null || value === '') return ''
  const amount = Number(value)
  return Number.isFinite(amount) ? decimalFormatter.format(amount) : ''
}

export function formatPercentageInput(value: string): string {
  const sanitized = value.replace(/\./g, ',').replace(/[^\d,]/g, '')
  const [integer, ...fraction] = sanitized.split(',')
  const whole = integer.slice(0, 3)
  return fraction.length ? `${whole},${fraction.join('').slice(0, 2)}` : whole
}

export function formatTaxDocument(value: string, kind: TaxDocumentKind): string {
  if (kind === 'CPF') {
    const digits = value.replace(/\D/g, '').slice(0, 11)
    const first = digits.slice(0, 3)
    const second = digits.slice(3, 6)
    const third = digits.slice(6, 9)
    const final = digits.slice(9, 11)
    return [
      first,
      second && `.${second}`,
      third && `.${third}`,
      final && `-${final}`,
    ].filter(Boolean).join('')
  }

  const characters = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14)
  const base = characters.slice(0, 12)
  const checkDigits = characters.slice(12).replace(/\D/g, '').slice(0, 2)
  const first = base.slice(0, 2)
  const second = base.slice(2, 5)
  const third = base.slice(5, 8)
  const fourth = base.slice(8, 12)
  const final = checkDigits
  return [
    first,
    second && `.${second}`,
    third && `.${third}`,
    fourth && `/${fourth}`,
    final && `-${final}`,
  ].filter(Boolean).join('')
}

export function unmaskTaxDocument(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function formatEquipmentStatus(value: string): string {
  const labels: Record<string, string> = {
    novo: 'Novo',
    disponivel: 'Disponível',
    locado: 'Locado',
    manutencao: 'Manutenção',
    em_manutencao_externa: 'Em manutenção externa',
    baixado: 'Baixado',
  }
  return labels[value] ?? value
}
