import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { usePermissions } from '../../shared/auth/use-permissions'
import { formatCurrencyBRL, formatDate } from '../../shared/formatters'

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

function financialQueryPath(type: 'pagar' | 'receber', status: string, month: string): string {
  const params = new URLSearchParams({ type })
  if (status) params.set('status', status)
  if (month) params.set('month', month)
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
  const [settlementDate, setSettlementDate] = useState(localDate())
  const [message, setMessage] = useState('')
  const receivables = useQuery({
    queryKey: ['financial-titles', 'receber', status, month],
    queryFn: () => api.get<FinancialTitle[]>(financialQueryPath('receber', status, month)),
    enabled: canViewReceivables && type !== 'pagar',
  })
  const payables = useQuery({
    queryKey: ['financial-titles', 'pagar', status, month],
    queryFn: () => api.get<FinancialTitle[]>(financialQueryPath('pagar', status, month)),
    enabled: canViewPayables && type !== 'receber',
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

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">Contas a pagar e receber</h2>
        <p className="mt-1 text-sm text-slate-500">
          Consulte parcelas de locações e compras. A data de quitação é registrada para o fluxo mensal.
        </p>
      </div>
      {message && <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-700" role="status">{message}</p>}
      <div className="flex flex-wrap gap-3">
        <select
          aria-label="Tipo de título"
          className="input max-w-56"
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
        <select
          aria-label="Situação financeira"
          className="input max-w-56"
          value={status}
          onChange={event => setStatus(event.target.value)}
        >
          <option value="">Todas as situações</option>
          <option value="aberto">Em aberto</option>
          <option value="quitado">Quitado</option>
        </select>
        <input
          aria-label="Mês de referência"
          className="input max-w-56"
          type="month"
          value={month}
          onChange={event => setMonth(event.target.value)}
        />
        {(canSettleReceivables || canSettlePayables) && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Data de quitação
            <input
              aria-label="Data de quitação"
              className="input max-w-48"
              type="date"
              value={settlementDate}
              onChange={event => setSettlementDate(event.target.value)}
            />
          </label>
        )}
      </div>
      {loading ? (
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
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(title.paidOn)}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {title.status === 'aberto' && canSettle ? (
                        <button className="button-primary" onClick={() => void settle(title)} type="button">
                          {title.type === 'receber' ? 'Registrar recebimento' : 'Registrar pagamento'}
                        </button>
                      ) : '—'}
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
