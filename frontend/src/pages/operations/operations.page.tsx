import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import {
  formatCurrencyBRL,
  formatCurrencyInputValue,
  formatDate,
  formatEquipmentStatus,
  formatMonth,
  formatPercentage,
  parseCurrencyInput,
} from '../../shared/formatters'
import { usePermissions } from '../../shared/auth/use-permissions'
import { ClearFiltersButton } from '../shared/clear-filters-button'
import { FinancialTitlesPanel } from './financial-titles-panel.component'
import { MonthFilterInput } from './month-filter.input'
import { isMonthFilterValid } from './month-filter.utils'

type Tab = 'requests' | 'entries' | 'finance' | 'reports'
type Row = Record<string, unknown> & { id: string }
type PurchaseInstallment = { dueDate: string; amountCents: number }

function localDate(): string {
  const date = new Date()
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

const reportHeaders: Record<string, string> = {
  month: 'Mês',
  type: 'Tipo',
  status: 'Situação',
  count: 'Quantidade',
  total: 'Valor total',
  category: 'Categoria',
  quantity: 'Quantidade',
  daily_rate_total: 'Valor total das diárias',
  achievement_percent: 'Meta atingida',
  discount_percent: 'Desconto',
  rental_count: 'Locações',
  rental_target: 'Meta',
}

function formatOperationStatus(value: string): string {
  const labels: Record<string, string> = {
    pendente: 'Pendente',
    aprovada: 'Aprovada',
    rejeitada: 'Rejeitada',
    aberto: 'Em aberto',
    quitado: 'Quitado',
  }
  return labels[value] ?? formatEquipmentStatus(value)
}

export function OperationsPage() {
  const { can } = usePermissions()
  const canManageRequests = can(Permission.ManageAcquisitionRequests)
  const canEvaluateRequests = can(Permission.EvaluateAcquisitionRequests)
  const canManageEntries = can(Permission.ManageStockEntries)
  const canReadReports = can(Permission.ReadReports)
  const canViewFinancialTitles = can(Permission.ReadFinancialTitles)
    || can(Permission.SettleReceivables)
    || can(Permission.SettlePayables)
  const canViewRequests = canManageRequests || canEvaluateRequests
  const tabs: Array<{ id: Tab; label: string; visible: boolean }> = [
    { id: 'requests', label: 'Aquisição', visible: canViewRequests },
    { id: 'entries', label: 'Entradas de estoque', visible: canManageEntries },
    { id: 'finance', label: 'Contas a pagar e receber', visible: canViewFinancialTitles },
    { id: 'reports', label: 'Relatórios', visible: canReadReports },
  ]
  const [tab, setTab] = useState<Tab>(
    canViewRequests
      ? 'requests'
      : canManageEntries
        ? 'entries'
        : canViewFinancialTitles
          ? 'finance'
          : 'reports',
  )
  const [equipmentId, setEquipmentId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [justification, setJustification] = useState('')
  const [entryType, setEntryType] = useState('compra')
  const [supplierName, setSupplierName] = useState('')
  const [note, setNote] = useState('')
  const [paymentMode, setPaymentMode] = useState<'avista' | 'parcelado'>('avista')
  const [purchaseInstallments, setPurchaseInstallments] = useState<PurchaseInstallment[]>([
    { dueDate: localDate(), amountCents: 0 },
  ])
  const [report, setReport] = useState('stock-position')
  const [month, setMonth] = useState('')
  const [status, setStatus] = useState('')
  const [message, setMessage] = useState('')
  const queryClient = useQueryClient()

  const equipments = useQuery({
    queryKey: ['equipments'],
    queryFn: () => api.get<Row[]>('/equipments'),
    enabled: (tab === 'requests' && canManageRequests) || (tab === 'entries' && canManageEntries),
  })
  const requests = useQuery({
    queryKey: ['acquisition-requests'],
    queryFn: () => api.get<Row[]>('/acquisition-requests'),
    enabled: tab === 'requests' && canViewRequests,
  })
  const entries = useQuery({
    queryKey: ['stock-entries'],
    queryFn: () => api.get<Row[]>('/stock-entries'),
    enabled: tab === 'entries' && canManageEntries,
  })
  const reportData = useQuery({
    queryKey: ['report', report, month, status],
    queryFn: () => {
      const params = new URLSearchParams()
      if (report === 'financial-monthly' && month) params.set('month', month)
      if (report === 'stock-position' && status) params.set('status', status)
      const query = params.toString()
      return api.get<Row[]>(`/reports/${report}${query ? `?${query}` : ''}`)
    },
    enabled: tab === 'reports'
      && canReadReports
      && (report !== 'financial-monthly' || isMonthFilterValid(month)),
  })
  const reportValue = (key: string, value: unknown) => {
    if (value == null) return 'N/D'
    if (key === 'month') return formatMonth(value)
    if (key === 'status') return formatOperationStatus(String(value))
    if (key === 'requested_at' || key === 'registered_at') return formatDate(value)
    if (key === 'total' || key === 'daily_rate_total') return formatCurrencyBRL(String(value))
    if (key === 'discount_percent' || key === 'achievement_percent') {
      return formatPercentage(String(value))
    }
    if (key === 'type' && value === 'receber') return 'A receber'
    if (key === 'type' && value === 'pagar') return 'A pagar'
    return String(value)
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canManageRequests) return
    setMessage('')
    try {
      await api.post('/acquisition-requests', {
        items: [{ equipmentId, quantity }],
        justification,
      })
      setMessage('Solicitação registrada como pendente.')
      setJustification('')
      await queryClient.invalidateQueries({ queryKey: ['acquisition-requests'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Erro ao registrar')
    }
  }

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canManageEntries) return
    setMessage('')
    try {
      if (
        entryType === 'compra'
        && (!purchaseInstallments.length
          || purchaseInstallments.some(item => !item.dueDate || item.amountCents <= 0))
      ) {
        setMessage('Informe a data e o valor de cada parcela da compra.')
        return
      }
      await api.post('/stock-entries', {
        equipmentId,
        entryType,
        quantity,
        supplierName,
        note,
        ...(entryType === 'compra' ? { paymentMode, installments: purchaseInstallments } : {}),
      })
      setMessage('Entrada de estoque registrada.')
      setPurchaseInstallments([{ dueDate: localDate(), amountCents: 0 }])
      await queryClient.invalidateQueries({ queryKey: ['stock-entries'] })
      await queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      await queryClient.invalidateQueries({ queryKey: ['equipments'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Erro ao registrar')
    }
  }

  async function evaluate(id: string, value: 'aprovada' | 'rejeitada') {
    if (!canEvaluateRequests) return
    try {
      await api.patch(`/acquisition-requests/${id}/evaluate`, { status: value })
      setMessage(`Solicitação ${value}.`)
      await queryClient.invalidateQueries({ queryKey: ['acquisition-requests'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha na avaliação')
    }
  }

  function editPurchaseInstallment(index: number, change: Partial<PurchaseInstallment>) {
    setPurchaseInstallments(rows => rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  }

  const display = (value: unknown) => (value == null ? 'N/D' : String(value))

  return (
    <section className="space-y-5">
      <header>
        <h1 className="page-title">Operações e relatórios</h1>
        <p className="mt-1 text-sm text-slate-500">
          Solicitações internas, entradas de estoque e consultas.
        </p>
      </header>
      <nav aria-label="Seções de operações" className="flex flex-wrap gap-2">
        {tabs.filter(item => item.visible).map(item => (
          <button
            aria-current={tab === item.id ? 'page' : undefined}
            className={tab === item.id ? 'button-primary' : 'button-secondary'}
            key={item.id}
            onClick={() => setTab(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </nav>
      {message && <p className="card px-4 py-3 text-sm text-violet-700" role="status">{message}</p>}

      {tab === 'requests' && canViewRequests && (
        <div className="space-y-4">
          {canManageRequests && (
            <form
              onSubmit={event => void submitRequest(event)}
              className="card space-y-4 p-5"
            >
              <h2 className="text-lg font-semibold">Registrar solicitação de aquisição</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                  Equipamento
                  <select
                    required
                    className="input mt-2"
                    value={equipmentId}
                    onChange={event => setEquipmentId(event.target.value)}
                  >
                    <option value="">Selecione equipamento</option>
                    {(equipments.data ?? []).map(item => (
                      <option key={item.id} value={item.id}>
                        {display(item.name)} ({display(item.code)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Quantidade
                  <input
                    className="input mt-2"
                    min={1}
                    type="number"
                    value={quantity}
                    onChange={event => setQuantity(Number(event.target.value))}
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                  Justificativa (opcional)
                  <textarea
                    className="input mt-2"
                    value={justification}
                    onChange={event => setJustification(event.target.value)}
                  />
                </label>
              </div>
              <button className="button-primary" type="submit">
                Enviar solicitação
              </button>
            </form>
          )}
          <div className="card overflow-hidden">
            <h2 className="border-b border-slate-200 px-5 py-4 text-lg font-semibold">Solicitações pendentes e histórico</h2>
            {requests.isLoading ? (
              <p className="p-5 text-slate-500">Carregando...</p>
            ) : requests.isError ? (
              <p className="p-5 text-rose-600">Não foi possível carregar as solicitações.</p>
            ) : (
              <>
                {(requests.data ?? []).length ? (
                  <div className="divide-y divide-slate-100">
                    {(requests.data ?? []).map(request => (
                      <div
                        key={request.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">
                            {formatOperationStatus(String(request.status))} · {formatDate(request.requested_at)}
                          </p>
                          <p className="mt-1 text-sm text-slate-500">{display(request.justification)}</p>
                        </div>
                        {canEvaluateRequests && request.status === 'pendente' && (
                          <div className="flex gap-2">
                            <button
                              className="button-primary"
                              onClick={() => void evaluate(request.id, 'aprovada')}
                              type="button"
                            >
                              Aprovar
                            </button>
                            <button
                              className="button-secondary"
                              onClick={() => void evaluate(request.id, 'rejeitada')}
                              type="button"
                            >
                              Rejeitar
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="p-5 text-slate-500">Nenhuma solicitação.</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'entries' && canManageEntries && (
        <div className="space-y-4">
          <form
            onSubmit={event => void submitEntry(event)}
            className="card space-y-4 p-5"
          >
            <h2 className="text-lg font-semibold">
              Registrar entrada por compra ou retorno de manutenção
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                Equipamento
                <select
                  required
                  className="input mt-2"
                  value={equipmentId}
                  onChange={event => setEquipmentId(event.target.value)}
                >
                  <option value="">Selecione equipamento</option>
                  {(equipments.data ?? []).map(item => (
                    <option key={item.id} value={item.id}>
                      {display(item.name)} ({display(item.code)}) · {formatEquipmentStatus(String(item.status ?? ''))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Tipo de entrada
                <select className="input mt-2" value={entryType} onChange={event => setEntryType(event.target.value)}>
                  <option value="compra">Compra</option>
                  <option value="retorno_manutencao">Retorno da manutenção</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Quantidade
                <input
                  className="input mt-2"
                  min={1}
                  type="number"
                  value={quantity}
                  onChange={event => setQuantity(Number(event.target.value))}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Fornecedor{entryType === 'compra' ? '' : ' (opcional)'}
                <input
                  className="input mt-2"
                  required={entryType === 'compra'}
                  value={supplierName}
                  onChange={event => setSupplierName(event.target.value)}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Observação / referência
                <input className="input mt-2" value={note} onChange={event => setNote(event.target.value)} />
              </label>
            </div>
            {entryType === 'compra' && (
              <fieldset className="space-y-4 rounded-xl border border-slate-200 p-4">
                <legend className="px-1 text-sm font-semibold text-slate-700">Pagamento da compra</legend>
                <label className="block text-sm font-medium text-slate-700">
                  Forma de pagamento
                  <select
                    className="input mt-2 max-w-sm"
                    value={paymentMode}
                    onChange={event => {
                      if (event.target.value === 'avista' || event.target.value === 'parcelado') {
                        const mode = event.target.value
                        setPaymentMode(mode)
                        if (mode === 'avista') {
                          setPurchaseInstallments(rows => rows.slice(0, 1))
                        }
                      }
                    }}
                  >
                    <option value="avista">À vista</option>
                    <option value="parcelado">Parcelado</option>
                  </select>
                </label>
                <div className="space-y-3">
                  {purchaseInstallments.map((installment, index) => (
                    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" key={index}>
                      <label className="block text-sm font-medium text-slate-700">
                        {paymentMode === 'avista' ? 'Data do pagamento' : 'Vencimento'}
                        <input
                          className="input mt-2"
                          required
                          type="date"
                          value={installment.dueDate}
                          onChange={event => editPurchaseInstallment(index, { dueDate: event.target.value })}
                        />
                      </label>
                      <label className="block text-sm font-medium text-slate-700">
                        Valor da parcela
                        <input
                          className="input mt-2"
                          inputMode="decimal"
                          placeholder="R$ 0,00"
                          required
                          type="text"
                          value={installment.amountCents ? formatCurrencyInputValue(installment.amountCents / 100) : ''}
                          onChange={event => editPurchaseInstallment(index, {
                            amountCents: Math.round((parseCurrencyInput(event.target.value) ?? 0) * 100),
                          })}
                        />
                      </label>
                      {paymentMode === 'parcelado' && purchaseInstallments.length > 1 && (
                        <button
                          className="button-secondary self-end"
                          onClick={() => setPurchaseInstallments(rows => rows.filter((_, i) => i !== index))}
                          type="button"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {paymentMode === 'parcelado' && (
                  <button
                    className="button-secondary"
                    onClick={() => setPurchaseInstallments(rows => [
                      ...rows,
                      { dueDate: localDate(), amountCents: 0 },
                    ])}
                    type="button"
                  >
                    Adicionar parcela
                  </button>
                )}
              </fieldset>
            )}
            <button className="button-primary" type="submit">
              Registrar entrada
            </button>
          </form>
          <div className="card overflow-hidden">
            <h2 className="border-b border-slate-200 px-5 py-4 text-lg font-semibold">Histórico de entradas</h2>
            {entries.isLoading ? (
              <p className="p-5 text-slate-500">Carregando...</p>
            ) : entries.isError ? (
              <p className="p-5 text-rose-600">Não foi possível carregar as entradas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      {['Data', 'Equipamento', 'Tipo', 'Quantidade'].map(header => (
                        <th className="whitespace-nowrap px-4 py-3 font-semibold" key={header}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(entries.data ?? []).map(entry => (
                      <tr className="border-t border-slate-100" key={entry.id}>
                        <td className="px-4 py-3">{formatDate(entry.registered_at)}</td>
                        <td className="px-4 py-3">{display(entry.equipment_name)}</td>
                        <td className="px-4 py-3">{entry.entry_type === 'retorno_manutencao' ? 'Retorno da manutenção' : 'Compra'}</td>
                        <td className="px-4 py-3">{display(entry.quantity)}</td>
                      </tr>
                    ))}
                    {!entries.data?.length && (
                      <tr><td className="px-4 py-5 text-slate-500" colSpan={4}>Nenhuma entrada.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'finance' && canViewFinancialTitles && (
        <FinancialTitlesPanel />
      )}

      {tab === 'reports' && canReadReports && (
        <div className="card space-y-4 p-5">
          <h2 className="text-lg font-semibold">Relatórios</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Relatório
              <select
                className="input mt-1 block max-w-lg"
                value={report}
                onChange={event => setReport(event.target.value)}
              >
                <option value="financial-monthly">Fluxo financeiro mensal</option>
                <option value="stock-position">Posição de estoque e situação do acervo</option>
                <option value="promotions-performance">Desempenho e metas promocionais</option>
              </select>
            </label>
            {report === 'financial-monthly' && (
              <MonthFilterInput
                id="financial-report-month"
                label="Mês do fluxo financeiro"
                value={month}
                onChange={setMonth}
              />
            )}
            {report === 'stock-position' && (
              <label className="block text-sm font-medium text-slate-700">
                Situação do estoque
                <select
                  className="input mt-1 block max-w-56"
                  value={status}
                  onChange={event => setStatus(event.target.value)}
                >
                  <option value="">Todas situações</option>
                  {['disponivel', 'locado', 'manutencao', 'baixado'].map(itemStatus => (
                    <option key={itemStatus} value={itemStatus}>{formatEquipmentStatus(itemStatus)}</option>
                  ))}
                </select>
              </label>
            )}
            <ClearFiltersButton
              disabled={!month && !status}
              onClick={() => {
                setMonth('')
                setStatus('')
              }}
            />
          </div>
          {report === 'financial-monthly' && !isMonthFilterValid(month) ? null : reportData.isLoading ? (
            <p>Carregando relatório…</p>
          ) : reportData.isError ? (
            <p className="text-red-600">
              Falha ao consultar. Verifique se as migrações foram aplicadas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {Object.keys(reportData.data?.[0] ?? {}).map(key => (
                      <th className="whitespace-nowrap px-4 py-3 font-semibold" key={key}>{reportHeaders[key] ?? key}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(reportData.data ?? []).map((row, index) => (
                    <tr className="border-t border-slate-100" key={index}>
                      {Object.keys(row).map(key => (
                        <td className="px-4 py-3" key={key}>{reportValue(key, row[key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reportData.data?.length && (
                <p className="p-5 text-slate-500">Nenhum dado para os filtros selecionados.</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
