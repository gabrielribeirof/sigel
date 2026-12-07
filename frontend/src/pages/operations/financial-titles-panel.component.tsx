import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { usePermissions } from '../../shared/auth/use-permissions'
import { formatCurrencyBRL, formatDate } from '../../shared/formatters'
import { ClearFiltersButton } from '../shared/clear-filters-button'
import { MonthFilterInput } from './month-filter.input'
import { isMonthFilterValid } from './month-filter.utils'

type FinancialTitle = {
  id: string
  description: string
  counterparty: string
  installment: number
  dueDate: string
  amount: string
  status: 'aberto' | 'quitado'
  paidOn: string | null
} & (
  | { type: 'receber'; rentalId: string }
  | { type: 'pagar'; rentalId: null }
)

function localDate(): string {
  const date = new Date()
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function financialQueryPath(
  type: 'pagar' | 'receber',
  status: string,
  month: string,
  paidOn: string,
): string {
  const params = new URLSearchParams({ type })
  if (status) params.set('status', status)
  if (month) params.set('month', month)
  if (paidOn) params.set('paidOn', paidOn)
  return `/financial-titles?${params.toString()}`
}

export function FinancialTitlesPanel() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const canReadFinancialTitles = can(Permission.ReadFinancialTitles)
  const canSettleReceivables = can(Permission.SettleReceivables)
  const canSettlePayables = can(Permission.SettlePayables)
  const canViewReceivables = canReadFinancialTitles || canSettleReceivables
  const canViewPayables = canReadFinancialTitles || canSettlePayables
  const [type, setType] = useState<'all' | 'pagar' | 'receber'>('all')
  const [status, setStatus] = useState('')
  const [month, setMonth] = useState('')
  const [paidOnFilter, setPaidOnFilter] = useState('')
  const [settlementDate, setSettlementDate] = useState(localDate())
  const [missingSettlementDates, setMissingSettlementDates] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const monthIsValid = isMonthFilterValid(month)
  const hasFilters = type !== 'all' || Boolean(status || month || paidOnFilter)
  const receivables = useQuery({
    queryKey: ['financial-titles', 'receber', status, month, paidOnFilter],
    queryFn: () => api.get<FinancialTitle[]>(financialQueryPath('receber', status, month, paidOnFilter)),
    enabled: canViewReceivables && type !== 'pagar' && monthIsValid,
  })
  const payables = useQuery({
    queryKey: ['financial-titles', 'pagar', status, month, paidOnFilter],
    queryFn: () => api.get<FinancialTitle[]>(financialQueryPath('pagar', status, month, paidOnFilter)),
    enabled: canViewPayables && type !== 'receber' && monthIsValid,
  })
  const titles = [
    ...(type !== 'pagar' ? receivables.data ?? [] : []),
    ...(type !== 'receber' ? payables.data ?? [] : []),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const loading
    = (type !== 'pagar' && receivables.isLoading)
      || (type !== 'receber' && payables.isLoading)
  const error
    = (type !== 'pagar' && receivables.isError)
      || (type !== 'receber' && payables.isError)

  async function settle(title: FinancialTitle) {
    if (!settlementDate) {
      setMessage('Informe a data de quitação.')
      return
    }
    setMessage('')
    const path = title.type === 'receber'
      ? `/financial-titles/receivables/${title.rentalId}/${title.installment}/settle`
      : `/financial-titles/payables/${title.id}/settle`
    try {
      const result = await api.post<{ message: string }>(path, { paidOn: settlementDate })
      setMessage(result.message)
      await queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      await queryClient.invalidateQueries({ queryKey: ['report', 'financial-monthly'] })
    } catch (requestError) {
      setMessage(requestError instanceof Error
        ? requestError.message
        : 'Falha ao registrar a quitação.')
    }
  }

  async function addMissingSettlementDate(title: FinancialTitle) {
    const paidOn = missingSettlementDates[title.id] ?? ''
    if (!paidOn) {
      setMessage('Informe a data real de quitação.')
      return
    }
    setMessage('')
    try {
      const result = await api.patch<{ message: string }>(
        `/financial-titles/payables/${title.id}/settlement-date`,
        { paidOn },
      )
      setMessage(result.message)
      await queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      await queryClient.invalidateQueries({ queryKey: ['report', 'financial-monthly'] })
    } catch (requestError) {
      setMessage(requestError instanceof Error
        ? requestError.message
        : 'Falha ao registrar a data de quitação.')
    }
  }

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">Contas a pagar e receber</h2>
        <p className="mt-1 text-sm text-slate-500">
          Filtre por mês ou pela data exata da quitação. Ao registrar um pagamento ou recebimento, ajuste a data se o lançamento for tardio.
        </p>
      </div>
      {message && <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-700" role="status">{message}</p>}
      <div className="flex flex-wrap items-start gap-3">
        <label className="block text-sm font-medium text-slate-700">
          Tipo de título
          <select
            className="input mt-1 block max-w-56"
            value={type}
            onChange={event => {
              if (event.target.value === 'all' || event.target.value === 'pagar' || event.target.value === 'receber') {
                setType(event.target.value)
              }
            }}
          >
            <option value="all">Todos os títulos</option>
            {canViewPayables && <option value="pagar">A pagar</option>}
            {canViewReceivables && <option value="receber">A receber</option>}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Situação financeira
          <select
            className="input mt-1 block max-w-56"
            value={status}
            onChange={event => setStatus(event.target.value)}
          >
            <option value="">Todas as situações</option>
            <option value="aberto">Em aberto</option>
            <option value="quitado">Quitado</option>
          </select>
        </label>
        <MonthFilterInput
          id="financial-title-month"
          label="Mês de referência"
          value={month}
          onChange={setMonth}
        />
        <label className="block text-sm font-medium text-slate-700">
          Data da quitação
          <input
            aria-label="Filtrar por data de quitação"
            className="input mt-1 block max-w-48"
            type="date"
            value={paidOnFilter}
            onChange={event => setPaidOnFilter(event.target.value)}
          />
        </label>
        {(canSettleReceivables || canSettlePayables) && (
          <label className="block text-sm font-medium text-slate-700">
            Data para registrar quitação
            <input
              aria-label="Data para registrar quitação"
              className="input mt-1 block max-w-48"
              type="date"
              value={settlementDate}
              onChange={event => setSettlementDate(event.target.value)}
            />
          </label>
        )}
        <ClearFiltersButton
          className="mt-6"
          disabled={!hasFilters}
          onClick={() => {
            setType('all')
            setStatus('')
            setMonth('')
            setPaidOnFilter('')
          }}
        />
      </div>
      {!monthIsValid ? null : loading ? (
        <p className="text-slate-500">Carregando títulos...</p>
      ) : error ? (
        <p className="text-rose-600">Não foi possível carregar os títulos financeiros.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {['Tipo', 'Descrição', 'Fornecedor / cliente', 'Parcela', 'Vencimento', 'Valor', 'Situação', 'Quitação', 'Ação'].map(header => (
                  <th className="whitespace-nowrap px-4 py-3 font-semibold" key={header}>{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {titles.map(title => {
                const canSettle = title.type === 'receber'
                  ? canSettleReceivables
                  : canSettlePayables
                return (
                  <tr className="border-t border-slate-100" key={`${title.type}-${title.id}`}>
                    <td className="whitespace-nowrap px-4 py-3">{title.type === 'receber' ? 'A receber' : 'A pagar'}</td>
                    <td className="px-4 py-3">{title.description}</td>
                    <td className="px-4 py-3">{title.counterparty}</td>
                    <td className="whitespace-nowrap px-4 py-3">{title.installment}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(title.dueDate)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatCurrencyBRL(title.amount)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{title.status === 'aberto' ? 'Em aberto' : 'Quitado'}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {title.paidOn ? formatDate(title.paidOn) : title.status === 'aberto' ? '' : (
                        title.type === 'pagar' && canSettlePayables ? (
                          <div className="flex items-end gap-2">
                            <label className="block min-w-44 text-xs font-medium text-slate-700">
                              Data de quitação
                              <input
                                aria-label={`Data de quitação para ${title.description}`}
                                className="input mt-1 block"
                                type="date"
                                value={missingSettlementDates[title.id] ?? ''}
                                onChange={event => setMissingSettlementDates(current => ({
                                  ...current,
                                  [title.id]: event.target.value,
                                }))}
                              />
                            </label>
                            <button
                              className="button-secondary"
                              onClick={() => void addMissingSettlementDate(title)}
                              type="button"
                            >
                              Salvar data
                            </button>
                          </div>
                        ) : 'N/D'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {title.status === 'aberto' && canSettle ? (
                        <button className="button-primary" onClick={() => void settle(title)} type="button">
                          {title.type === 'receber' ? 'Registrar recebimento' : 'Registrar pagamento'}
                        </button>
                      ) : 'N/D'}
                    </td>
                  </tr>
                )
              })}
              {!titles.length && (
                <tr><td className="px-4 py-5 text-slate-500" colSpan={9}>Nenhum título encontrado.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
