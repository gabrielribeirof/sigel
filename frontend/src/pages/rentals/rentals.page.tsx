import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { useAuth } from '../../shared/auth/use-auth'
import { Tooltip } from '../shared/tooltip'
import {
  formatCurrencyBRL,
  formatCurrencyInputValue,
  formatDate,
  parseCurrencyInput,
} from '../../shared/formatters'

type Customer = { id: string; name: string; document: string; type: string }
type Option = {
  equipmentId: string
  code: string
  categoryId: string
  categoryName: string
  name: string
  available: number
  dailyRate: number
}
type Item = { equipmentId: string; quantity: number }
type Installment = { dueDate: string; amountCents: number; paidOn: string | null }
type Rental = Record<string, unknown>
type Preview = {
  days: number
  totalCents: number
  discountCents: number
  installments: Installment[]
  customer: { name: string }
  pickupDate: string
  returnDate: string
  items: Array<Item & {
    code: string
    name: string
    categoryName: string
    available: number
    dailyRate: number
  }>
}

const money = (cents: number) => formatCurrencyBRL(cents / 100)

export function RentalsPage() {
  const client = useQueryClient()
  const { user } = useAuth()
  const employeeRequiredMessage = 'Registrar uma locação exige um usuário vinculado a um funcionário ativo.'
  const options = useQuery({
    queryKey: ['rental-options'],
    queryFn: () =>
      api.get<{ customers: Customer[]; equipments: Option[]; promotions: { id: string; name: string }[] }>(
        '/rentals/options',
      ),
  })
  const rentals = useQuery({
    queryKey: ['rentals'],
    queryFn: () => api.get<Rental[]>('/rentals'),
  })
  const [customerId, setCustomerId] = useState('')
  const [pickupDate, setPickupDate] = useState('')
  const [returnDate, setReturnDate] = useState('')
  const [selected, setSelected] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [items, setItems] = useState<Item[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [promotionId, setPromotionId] = useState('')
  const [installments, setInstallments] = useState<Installment[]>([])
  const [success, setSuccess] = useState('')

  const addInstallment = () =>
    setInstallments(rows => [...rows, { dueDate: returnDate, amountCents: 0, paidOn: null }])
  const editInstallment = (index: number, change: Partial<Installment>) =>
    setInstallments(rows => rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  const chosen = options.data?.equipments.find(x => x.equipmentId === selected)
  const reset = () => {
    setCustomerId('')
    setPickupDate('')
    setReturnDate('')
    setItems([])
    setPreview(null)
    setError('')
    setSuccess('')
    setPromotionId('')
    setInstallments([])
    setSelected('')
    setQuantity(1)
  }
  const add = () => {
    if (!chosen) {
      setError('Selecione um equipamento.')
      return
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setError('Informe uma quantidade inteira positiva.')
      return
    }
    const existing = items.find(item => item.equipmentId === chosen.equipmentId)
    if (existing) {
      setError('Equipamento repetido. Ajuste a quantidade na linha existente.')
      return
    }
    setItems(old => [...old, { equipmentId: chosen.equipmentId, quantity }])
    setError('')
    setSelected('')
    setQuantity(1)
  }
  const payload = {
    customerId,
    pickupDate,
    returnDate,
    items,
    promotionId: promotionId || null,
    installments,
  }
  const showPreview = async () => {
    setBusy(true)
    setError('')
    try {
      setPreview(await api.post<Preview>('/rentals/preview', payload))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível validar a locação.')
    } finally {
      setBusy(false)
    }
  }
  const confirm = async () => {
    if (!preview) return
    setBusy(true)
    setError('')
    try {
      const receipt = await api.post<{ message: string }>('/rentals', {
        ...payload,
        expectedTotalCents: preview.totalCents,
      })
      reset()
      setSuccess(receipt.message)
      await Promise.all(
        ['rentals', 'rental-options', 'pending-returns', 'promotions', 'equipments'].map(key =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível registrar a locação.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="page-title">Registro de Locação de Equipamentos</h1>
        <p className="mt-1 text-sm text-slate-500">Registre a saída dos equipamentos para um cliente.</p>
      </header>

      <div className="card space-y-4 p-5">
        <h2 className="font-semibold text-slate-900">Nova locação</h2>
        <fieldset disabled={busy || Boolean(preview)} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block text-sm font-medium text-slate-700">
              Cliente
              <select
                className="input mt-2"
                onChange={event => {
                  setCustomerId(event.target.value)
                  setInstallments([])
                  setSuccess('')
                }}
                value={customerId}
              >
                <option value="">Selecione um cliente</option>
                {(options.data?.customers ?? []).map(customer => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} - {customer.document}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Data de retirada
              <input
                className="input mt-2"
                onChange={event => setPickupDate(event.target.value)}
                type="date"
                value={pickupDate}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Devolução prevista
              <input
                className="input mt-2"
                onChange={event => setReturnDate(event.target.value)}
                type="date"
                value={returnDate}
              />
            </label>
          </div>

          <div className="grid items-end gap-3 md:grid-cols-[1fr_120px_auto]">
            <label className="block text-sm font-medium text-slate-700">
              Equipamento disponível
              <select
                className="input mt-2"
                onChange={event => setSelected(event.target.value)}
                value={selected}
              >
                <option value="">Selecione</option>
                {(options.data?.equipments ?? []).map(item => (
                  <option
                    key={item.equipmentId}
                    value={item.equipmentId}
                  >
                    {item.categoryName} / {item.name} · {item.code} ({item.available} disponíveis)
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Quantidade
              <input
                className="input mt-2"
                max={chosen?.available ?? 1}
                min="1"
                onChange={event => setQuantity(Number(event.target.value))}
                type="number"
                value={quantity}
              />
            </label>
            <button className="button-secondary" onClick={add} type="button">
              Adicionar
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-3 text-left">Equipamento</th>
                  <th className="p-3">Quantidade</th>
                  <th className="sticky right-0 z-10 min-w-28 border-l border-slate-200 bg-slate-50 p-3">
                    Ação
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr className="border-t border-slate-100" key={item.equipmentId}>
                    <td className="p-3">
                      {options.data?.equipments.find(equipment => equipment.equipmentId === item.equipmentId)?.name}
                    </td>
                    <td className="p-3 text-center">{item.quantity}</td>
                    <td className="sticky right-0 z-10 min-w-28 border-l border-slate-100 bg-white p-3 text-center">
                      <button
                        className="text-rose-600 hover:underline"
                        onClick={() => setItems(old => old.filter((_, itemIndex) => itemIndex !== index))}
                        type="button"
                      >
                        Remover
                      </button>
                    </td>
                  </tr>
                ))}
                {!items.length && (
                  <tr>
                    <td className="p-4 text-slate-500" colSpan={3}>
                      Nenhum equipamento adicionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Pacote promocional
            <select
              className="input mt-2"
              onChange={event => setPromotionId(event.target.value)}
              value={promotionId}
            >
              <option value="">Sem pacote</option>
              {options.data?.promotions.map(promotion => (
                <option key={promotion.id} value={promotion.id}>
                  {promotion.name}
                </option>
              ))}
            </select>
          </label>

          <p className="text-sm text-slate-600">
            {installments.length
              ? `Pagamento a prazo · ${installments.length} parcela(s)`
              : 'Pagamento à vista · baixa na confirmação'}
          </p>
          {options.data?.customers.find(customer => customer.id === customerId)?.type === 'PJ' && (
            <div className="space-y-3">
              {installments.map((row, index) => (
                <div className="flex flex-wrap items-end gap-3" key={index}>
                  <label className="block text-sm font-medium text-slate-700">
                    Parcela {index + 1} · vencimento
                    <input
                      className="input mt-2"
                      onChange={event => editInstallment(index, { dueDate: event.target.value })}
                      type="date"
                      value={row.dueDate}
                    />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Valor (R$)
                    <input
                      className="input mt-2"
                      inputMode="decimal"
                      onChange={event =>
                        editInstallment(index, { amountCents: Math.round((parseCurrencyInput(event.target.value) ?? 0) * 100) })
                      }
                      type="text"
                      value={row.amountCents > 0 ? formatCurrencyInputValue(row.amountCents / 100) : ''}
                    />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Pago em (opcional)
                    <input
                      className="input mt-2"
                      onChange={event =>
                        editInstallment(index, { paidOn: event.target.value || null })
                      }
                      type="date"
                      value={row.paidOn ?? ''}
                    />
                  </label>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <button className="button-secondary" onClick={addInstallment} type="button">
                  Adicionar parcela
                </button>
                {installments.length > 0 && (
                  <button
                    className="button-secondary"
                    onClick={() => setInstallments(rows => rows.slice(0, -1))}
                    type="button"
                  >
                    Remover última parcela
                  </button>
                )}
              </div>
            </div>
          )}
        </fieldset>

        {success && <p className="text-sm text-emerald-700" role="status">{success}</p>}
        {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}
        {!preview ? (
          <div className="flex justify-end gap-2">
            <button className="button-secondary" disabled={busy} onClick={reset} type="button">
              Cancelar
            </button>
            <button
              className="button-primary"
              disabled={busy}
              onClick={() => void showPreview()}
              type="button"
            >
              {busy ? 'Validando...' : 'Visualizar resumo'}
            </button>
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-violet-200 bg-violet-50 p-4">
            <h3 className="font-semibold text-slate-900">Resumo da locação</h3>
            <p>Cliente: {preview.customer.name}</p>
            <p>
              Retirada: {formatDate(preview.pickupDate)} · Devolução prevista: {formatDate(preview.returnDate)}
            </p>
            {preview.items.map(item => (
              <p key={item.equipmentId}>
                {item.categoryName} / {item.name} · {item.code}: {item.quantity} unidade(s) · {item.available} disponível(is)
              </p>
            ))}
            <p>
              {preview.days} diária(s) · Desconto {money(preview.discountCents)} · Total{' '}
              <strong>{money(preview.totalCents)}</strong>
            </p>
            {preview.installments.map((row, index) => (
              <p key={index}>
                Parcela {index + 1} · {money(row.amountCents)} · Vencimento {formatDate(row.dueDate)} ·{' '}
                {row.paidOn ? `Pago em ${formatDate(row.paidOn)}` : 'Em aberto'}
              </p>
            ))}
            <div className="flex justify-end gap-2">
              <button
                className="button-secondary"
                disabled={busy}
                onClick={() => setPreview(null)}
                type="button"
              >
                Voltar
              </button>
              <Tooltip content={!user?.hasActiveEmployee ? employeeRequiredMessage : undefined}>
                <button
                  className="button-primary"
                  disabled={busy || !user?.hasActiveEmployee}
                  onClick={() => void confirm()}
                  type="button"
                >
                  {busy ? 'Registrando...' : 'Confirmar locação'}
                </button>
              </Tooltip>
            </div>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-semibold text-slate-900">Histórico de locações</h2>
        </div>
        {rentals.isLoading ? (
          <p className="p-5 text-slate-500">Carregando...</p>
        ) : rentals.isError ? (
          <p className="p-5 text-rose-600">Não foi possível carregar o histórico.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-3 text-left">Cliente</th>
                  <th className="p-3">Retirada</th>
                  <th className="p-3">Devolução prevista</th>
                  <th className="p-3">Itens</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {(rentals.data ?? []).map(rental => (
                  <tr className="border-t border-slate-100" key={String(rental.id)}>
                    <td className="p-3">{String(rental.customerName)}</td>
                    <td className="p-3 text-center">{formatDate(rental.pickupDate)}</td>
                    <td className="p-3 text-center">{formatDate(rental.expectedReturnDate)}</td>
                    <td className="p-3 text-center">{String(rental.itemCount)}</td>
                    <td className="p-3 text-center">{String(rental.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
