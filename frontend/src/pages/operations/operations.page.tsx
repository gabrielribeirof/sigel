import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { SearchableSelect } from '../shared/searchable-select'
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
import { useAuth } from '../../shared/auth/use-auth'
import { ClearFiltersButton } from '../shared/clear-filters-button'
import type { EntityRow } from '../shared/entity-list'
import { Tooltip } from '../shared/tooltip'
import { FinancialTitlesPanel } from './financial-titles-panel.component'
import { MonthFilterInput } from './month-filter.input'
import { isMonthFilterValid } from './month-filter.utils'

type Tab = 'requests' | 'entries' | 'finance' | 'reports'
type Row = EntityRow & { id: string }
type PurchaseInstallment = { dueDate: string; amountCents: number }
type RequestItem = { equipmentId: string; quantity: number }
type RequestAllocation = { requestItemId: string; quantity: number }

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
  name: 'Promoção',
  start_date: 'Data inicial',
  end_date: 'Data final',
  achievement_percent: 'Meta atingida',
  discount_percent: 'Desconto',
  rental_count: 'Locações',
  rental_target: 'Meta',
  equipmentCode: 'Código',
  equipmentName: 'Equipamento',
  eventType: 'Evento',
  eventDate: 'Data',
  counterparty: 'Fornecedor / cliente',
  warrantyExpiresOn: 'Garantia até',
  observation: 'Observação',
  condition: 'Condição',
  returnDate: 'Data de devolução',
  unitCodes: 'Códigos das unidades',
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
  const { user } = useAuth()
  const employeeRequiredMessage = 'Esta operação exige um usuário vinculado a um funcionário ativo.'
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
  const [requestEquipmentId, setRequestEquipmentId] = useState('')
  const [requestQuantity, setRequestQuantity] = useState(1)
  const [requestItems, setRequestItems] = useState<RequestItem[]>([])
  const [justification, setJustification] = useState('')
  const [entryType, setEntryType] = useState('compra')
  const [supplierId, setSupplierId] = useState('')
  const [warrantyExpiresOn, setWarrantyExpiresOn] = useState('')
  const [returnCondition, setReturnCondition] = useState<'bom' | 'danificado'>('bom')
  const [requestAllocations, setRequestAllocations] = useState<RequestAllocation[]>([])
  const [note, setNote] = useState('')
  const [paymentMode, setPaymentMode] = useState<'avista' | 'parcelado'>('avista')
  const [purchaseInstallments, setPurchaseInstallments] = useState<PurchaseInstallment[]>([
    { dueDate: localDate(), amountCents: 0 },
  ])
  const [report, setReport] = useState('stock-position')
  const [month, setMonth] = useState('')
  const [status, setStatus] = useState('')
  const [historyEquipmentId, setHistoryEquipmentId] = useState('')
  const [message, setMessage] = useState('')
  const queryClient = useQueryClient()

  const equipments = useQuery({
    queryKey: ['equipments'],
    queryFn: () => api.get<Row[]>('/equipments'),
    enabled: (tab === 'requests' && canManageRequests)
      || (tab === 'entries' && canManageEntries)
      || (tab === 'reports' && report === 'equipment-history' && canReadReports),
  })
  const suppliers = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => api.get<EntityRow[]>('/suppliers'),
    enabled: tab === 'entries' && canManageEntries,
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
  const approvedRequestItems = useQuery({
    queryKey: ['approved-request-items', equipmentId],
    queryFn: () => api.get<Row[]>(
      `/acquisition-requests/approved-items?equipmentId=${encodeURIComponent(equipmentId)}`,
    ),
    enabled: tab === 'entries' && entryType === 'compra' && Boolean(equipmentId),
  })
  const reportData = useQuery({
    queryKey: ['report', report, month, status, historyEquipmentId],
    queryFn: () => {
      const params = new URLSearchParams()
      if (report === 'financial-monthly' && month) params.set('month', month)
      if (report === 'stock-position' && status) params.set('status', status)
      if (report === 'equipment-history' && historyEquipmentId) {
        params.set('equipmentId', historyEquipmentId)
      }
      const query = params.toString()
      return api.get<Row[]>(`/reports/${report}${query ? `?${query}` : ''}`)
    },
    enabled: tab === 'reports'
      && canReadReports
      && (report !== 'financial-monthly' || isMonthFilterValid(month))
      && (report !== 'equipment-history' || Boolean(historyEquipmentId)),
  })
  const reportValue = (key: string, value: unknown) => {
    if (value == null) return 'N/D'
    if (key === 'month') return formatMonth(value)
    if (key === 'status') return formatOperationStatus(String(value))
    if (key === 'requested_at' || key === 'registered_at' || key === 'start_date' || key === 'end_date') {
      return formatDate(value)
    }
    if (key === 'eventDate' || key === 'warrantyExpiresOn' || key === 'returnDate') return formatDate(value)
    if (key === 'total' || key === 'daily_rate_total') return formatCurrencyBRL(String(value))
    if (key === 'discount_percent' || key === 'achievement_percent') {
      return formatPercentage(String(value))
    }
    if (key === 'type' && value === 'receber') return 'A receber'
    if (key === 'type' && value === 'pagar') return 'A pagar'
    if (key === 'eventType') {
      const labels: Record<string, string> = {
        compra: 'Compra',
        envio_manutencao: 'Envio para manutenção',
        retorno_manutencao: 'Retorno da manutenção',
        baixa: 'Baixa',
        locacao: 'Locação',
      }
      return labels[String(value)] ?? String(value)
    }
    return String(value)
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canManageRequests) return
    setMessage('')
    try {
      await api.post('/acquisition-requests', {
        items: requestItems,
        justification,
      })
      setMessage('Solicitação registrada como pendente.')
      setRequestItems([])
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
        (entryType === 'compra' || entryType === 'retorno_manutencao')
        && !supplierId
      ) {
        setMessage('Selecione um fornecedor cadastrado.')
        return
      }
      if (
        entryType === 'compra'
        && (!purchaseInstallments.length
          || purchaseInstallments.some(item => !item.dueDate || item.amountCents <= 0)
          || requestAllocations.length === 0
          || requestAllocations.reduce((sum, item) => sum + item.quantity, 0) > quantity)
      ) {
        setMessage('Informe as parcelas e vincule solicitações aprovadas sem exceder a quantidade recebida.')
        return
      }
      await api.post('/stock-entries', {
        equipmentId,
        entryType,
        quantity,
        supplierId,
        note,
        ...(entryType === 'compra'
          ? {
              paymentMode,
              installments: purchaseInstallments,
              requestAllocations,
              warrantyExpiresOn,
            }
          : entryType === 'retorno_manutencao' ? { returnCondition } : {}),
      })
      setMessage('Entrada de estoque registrada.')
      setRequestAllocations([])
      setSupplierId('')
      setWarrantyExpiresOn('')
      setNote('')
      setPurchaseInstallments([{ dueDate: localDate(), amountCents: 0 }])
      await queryClient.invalidateQueries({ queryKey: ['stock-entries'] })
      await queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      await queryClient.invalidateQueries({ queryKey: ['equipments'] })
      await queryClient.invalidateQueries({ queryKey: ['approved-request-items'] })
      await queryClient.invalidateQueries({ queryKey: ['acquisition-requests'] })
      await queryClient.invalidateQueries({ queryKey: ['report', 'equipment-history'] })
      await queryClient.invalidateQueries({ queryKey: ['report', 'stock-position'] })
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

  function addRequestItem() {
    if (!requestEquipmentId || requestItems.some(item => item.equipmentId === requestEquipmentId)) {
      setMessage('Selecione um equipamento ainda não incluído na solicitação.')
      return
    }
    if (!Number.isSafeInteger(requestQuantity) || requestQuantity < 1) {
      setMessage('Informe uma quantidade inteira positiva.')
      return
    }
    setRequestItems(items => [...items, { equipmentId: requestEquipmentId, quantity: requestQuantity }])
    setRequestEquipmentId('')
    setRequestQuantity(1)
    setMessage('')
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
                    className="input mt-2"
                    value={requestEquipmentId}
                    onChange={event => setRequestEquipmentId(event.target.value)}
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
                      value={requestQuantity}
                      onChange={event => setRequestQuantity(Number(event.target.value))}
                  />
                </label>
                <button className="button-secondary self-end" onClick={addRequestItem} type="button">
                    Adicionar equipamento
                </button>
                {requestItems.length > 0 && (
                    <ul className="space-y-2 sm:col-span-2">
                      {requestItems.map(item => {
                        const equipment = equipments.data?.find(row => row.id === item.equipmentId)
                        return (
                          <li
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                            key={item.equipmentId}
                          >
                            <span>{display(equipment?.name)} · {display(equipment?.code)} · {item.quantity} unidade(s)</span>
                            <button
                              className="button-secondary"
                              onClick={() => setRequestItems(items => items.filter(row => row.equipmentId !== item.equipmentId))}
                              type="button"
                            >
                              Remover
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                )}
                <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                  Justificativa (opcional)
                  <textarea
                    className="input mt-2"
                    value={justification}
                    onChange={event => setJustification(event.target.value)}
                  />
                </label>
              </div>
              <Tooltip content={!user?.hasActiveEmployee ? employeeRequiredMessage : undefined}>
                <button
                  className="button-primary"
                  disabled={!requestItems.length || !user?.hasActiveEmployee}
                  type="submit"
                >
                  Enviar solicitação
                </button>
              </Tooltip>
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
                    {(requests.data ?? []).map((request) => {
                      const items = Array.isArray(request.items)
                        ? request.items as Array<Record<string, unknown>>
                        : []
                      return (
                        <div
                          key={request.id}
                          className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">
                              {formatOperationStatus(String(request.status))} · {formatDate(request.requested_at)}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">{display(request.justification)}</p>
                            <ul className="mt-2 space-y-1 text-sm text-slate-700">
                              {items.map(item => (
                                <li key={String(item.requestItemId)}>
                                  {display(item.equipmentName)} · {display(item.equipmentCode)} ·{' '}
                                  {display(item.quantity)} solicitada(s), {display(item.remainingQuantity)} pendente(s)
                                </li>
                              ))}
                            </ul>
                          </div>
                          {canEvaluateRequests && request.status === 'pendente' && (
                            <div className="flex gap-2">
                              <Tooltip content={!user?.hasActiveEmployee ? employeeRequiredMessage : undefined}>
                                <button
                                  className="button-primary"
                                  disabled={!user?.hasActiveEmployee}
                                  onClick={() => void evaluate(request.id, 'aprovada')}
                                  type="button"
                                >
                                  Aprovar
                                </button>
                              </Tooltip>
                              <Tooltip content={!user?.hasActiveEmployee ? employeeRequiredMessage : undefined}>
                                <button
                                  className="button-secondary"
                                  disabled={!user?.hasActiveEmployee}
                                  onClick={() => void evaluate(request.id, 'rejeitada')}
                                  type="button"
                                >
                                  Rejeitar
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>
                      )
                    })}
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
              Registrar compra ou movimentação de manutenção
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                Equipamento
                <select
                  required
                  className="input mt-2"
                  value={equipmentId}
                  onChange={event => {
                    setEquipmentId(event.target.value)
                    setRequestAllocations([])
                  }}
                >
                  <option value="">Selecione equipamento</option>
                  {(equipments.data ?? []).map(item => (
                    <option key={item.id} value={item.id}>
                      {display(item.name)} ({display(item.code)}) · disponível: {display(item.availableQuantity)} · manutenção: {Number(item.maintenanceQuantity ?? 0) + Number(item.inServiceQuantity ?? 0)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Tipo de movimentação
                <select
                  className="input mt-2"
                  value={entryType}
                  onChange={event => {
                    setEntryType(event.target.value)
                    setRequestAllocations([])
                  }}
                >
                  <option value="compra">Compra</option>
                  <option value="envio_manutencao">Envio para manutenção</option>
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
              <SearchableSelect
                label={entryType === 'retorno_manutencao' ? 'Fornecedor do serviço' : 'Fornecedor'}
                onChange={setSupplierId}
                options={suppliers.data ?? []}
                required={entryType === 'compra' || entryType === 'retorno_manutencao'}
                value={supplierId}
              />
              <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                Observação / referência
                <textarea
                  className="input mt-2"
                  maxLength={500}
                  value={note}
                  onChange={event => setNote(event.target.value)}
                />
                <span className="mt-1 block text-xs text-slate-500">{note.length}/500 caracteres</span>
              </label>
              {entryType === 'retorno_manutencao' && (
                <label className="block text-sm font-medium text-slate-700">
                  Condição no retorno
                  <select
                    className="input mt-2"
                    onChange={event => {
                      if (event.target.value === 'bom' || event.target.value === 'danificado') {
                        setReturnCondition(event.target.value)
                      }
                    }}
                    value={returnCondition}
                  >
                    <option value="bom">Íntegro / disponível</option>
                    <option value="danificado">Ainda danificado / manutenção</option>
                  </select>
                </label>
              )}
            </div>
            {entryType === 'compra' && (
              <fieldset className="space-y-4 rounded-xl border border-slate-200 p-4">
                <legend className="px-1 text-sm font-semibold text-slate-700">Solicitações aprovadas e garantia</legend>
                {approvedRequestItems.isLoading ? (
                  <p className="text-sm text-slate-500">Carregando solicitações aprovadas...</p>
                ) : approvedRequestItems.isError ? (
                  <p className="text-sm text-rose-600">Não foi possível carregar as solicitações aprovadas.</p>
                ) : (approvedRequestItems.data ?? []).length ? (
                  <div className="space-y-2">
                    {(approvedRequestItems.data ?? []).map(item => {
                      const allocation = requestAllocations.find(row => row.requestItemId === item.requestItemId)
                      const remaining = Number(item.remainingQuantity)
                      return (
                        <div
                          className="grid items-center gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_150px]"
                          key={String(item.requestItemId)}
                        >
                          <label className="flex items-start gap-2 text-sm font-normal text-slate-700">
                            <input
                              checked={Boolean(allocation)}
                              onChange={event => setRequestAllocations(rows => event.target.checked
                                ? [...rows, {
                                    requestItemId: String(item.requestItemId),
                                    quantity: Math.min(remaining, Math.max(1, quantity)),
                                  }]
                                : rows.filter(row => row.requestItemId !== item.requestItemId))}
                              type="checkbox"
                            />
                            <span>
                              Solicitação {String(item.requestId).slice(0, 8)} · {display(item.equipmentName)} ·{' '}
                              {remaining} unidade(s) ainda não recebida(s)
                            </span>
                          </label>
                          {allocation && (
                            <label className="block text-xs font-medium text-slate-600">
                              Quantidade atendida
                              <input
                                className="input mt-1"
                                max={remaining}
                                min={1}
                                onChange={event => setRequestAllocations(rows => rows.map(row => (
                                  row.requestItemId === item.requestItemId
                                    ? { ...row, quantity: Number(event.target.value) }
                                    : row
                                )))}
                                type="number"
                                value={allocation.quantity}
                              />
                            </label>
                          )}
                        </div>
                      )
                    })}
                    <p className="text-xs text-slate-500">
                      Vinculadas: {requestAllocations.reduce((sum, item) => sum + item.quantity, 0)} de {quantity} unidade(s) recebida(s).
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Não há itens de solicitação aprovados pendentes para este equipamento.</p>
                )}
                <label className="block max-w-sm text-sm font-medium text-slate-700">
                  Garantia válida até (opcional)
                  <input
                    className="input mt-2"
                    onChange={event => setWarrantyExpiresOn(event.target.value)}
                    type="date"
                    value={warrantyExpiresOn}
                  />
                </label>
              </fieldset>
            )}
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
            <Tooltip content={!user?.hasActiveEmployee ? employeeRequiredMessage : undefined}>
              <button className="button-primary" disabled={!user?.hasActiveEmployee} type="submit">
                Registrar entrada
              </button>
            </Tooltip>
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
                      {['Data', 'Equipamento', 'Tipo', 'Quantidade', 'Unidades', 'Fornecedor', 'Garantia até', 'Observação'].map(header => (
                        <th className="whitespace-nowrap px-4 py-3 font-semibold" key={header}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(entries.data ?? []).map(entry => (
                      <tr className="border-t border-slate-100" key={entry.id}>
                        <td className="px-4 py-3">{formatDate(entry.registered_at)}</td>
                        <td className="px-4 py-3">{display(entry.equipment_name)}</td>
                        <td className="px-4 py-3">{reportValue('eventType', entry.entry_type)}</td>
                        <td className="px-4 py-3">{display(entry.quantity)}</td>
                        <td className="px-4 py-3">{display(entry.unit_codes)}</td>
                        <td className="px-4 py-3">{display(entry.supplier_name)}</td>
                        <td className="px-4 py-3">{formatDate(entry.warranty_expires_on)}</td>
                        <td className="px-4 py-3">{display(entry.reference_note)}</td>
                      </tr>
                    ))}
                    {!entries.data?.length && (
                      <tr><td className="px-4 py-5 text-slate-500" colSpan={8}>Nenhuma movimentação.</td></tr>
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
          <div className="flex flex-wrap items-start gap-3">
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
                <option value="equipment-history">Histórico de locações e garantias por equipamento</option>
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
            {report === 'equipment-history' && (
              <label className="block text-sm font-medium text-slate-700">
                Equipamento
                <select
                  className="input mt-1 block max-w-56"
                  onChange={event => setHistoryEquipmentId(event.target.value)}
                  value={historyEquipmentId}
                >
                  <option value="">Selecione equipamento</option>
                  {(equipments.data ?? []).map(item => (
                    <option key={item.id} value={item.id}>
                      {display(item.name)} · {display(item.code)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ClearFiltersButton
              className="mt-6"
              disabled={!month && !status && !historyEquipmentId}
              onClick={() => {
                setMonth('')
                setStatus('')
                setHistoryEquipmentId('')
              }}
            />
          </div>
          {report === 'equipment-history' && !historyEquipmentId ? (
            <p className="text-sm text-slate-500">Selecione um equipamento para consultar seu histórico.</p>
          ) : report === 'financial-monthly' && !isMonthFilterValid(month) ? null : reportData.isLoading ? (
            <p>Carregando relatório…</p>
          ) : reportData.isError ? (
            <p className="text-red-600">
              Falha ao consultar. Verifique se as migrações foram aplicadas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              {(() => {
                const columns = Object.keys(reportData.data?.[0] ?? {}).filter(key => key !== 'id')
                return (
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        {columns.map(key => (
                          <th className="whitespace-nowrap px-4 py-3 font-semibold" key={key}>{reportHeaders[key] ?? key}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(reportData.data ?? []).map((row, index) => (
                        <tr className="border-t border-slate-100" key={index}>
                          {columns.map(key => (
                            <td className="px-4 py-3" key={key}>{reportValue(key, row[key])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              })()}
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
