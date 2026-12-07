import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { useAuth } from '../../shared/auth/use-auth'
import { formatDate, formatTaxDocument } from '../../shared/formatters'
import { ClearFiltersButton } from '../shared/clear-filters-button'
import { Tooltip } from '../shared/tooltip'

type Pending = {
  id: string
  pickupDate: string
  expectedReturnDate: string
  customerName: string
  customerDocument: string
  itemCount: number
}
type Detail = {
  rental: Record<string, unknown>
  items: Array<{
    equipmentId: string
    code: string
    name: string
    categoryName: string
    quantity: number
    units: Array<{ id: string; code: string; status: string }>
  }>
}
type ReturnCondition = 'bom' | 'danificado'

export function ReturnsPage() {
  const client = useQueryClient()
  const { user } = useAuth()
  const pending = useQuery({
    queryKey: ['pending-returns'],
    queryFn: () => api.get<Pending[]>('/returns/pending'),
  })
  const [selected, setSelected] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [expectedReturnDate, setExpectedReturnDate] = useState('')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [actualReturnDate, setActualReturnDate] = useState('')
  const [conditions, setConditions] = useState<Record<string, ReturnCondition>>({})
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const normalizedSearch = customerSearch.trim().toLocaleLowerCase('pt-BR')
  const documentSearch = customerSearch.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const filteredPending = (pending.data ?? []).filter(rental => {
    const matchesName = rental.customerName.toLocaleLowerCase('pt-BR').includes(normalizedSearch)
    const matchesDocument = Boolean(documentSearch)
      && rental.customerDocument.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(documentSearch)
    const matchesReturnDate = !expectedReturnDate
      || rental.expectedReturnDate.slice(0, 10) === expectedReturnDate
    return (!normalizedSearch || matchesName || matchesDocument) && matchesReturnDate
  })

  const assessed = Boolean(
    actualReturnDate
      && detail?.items.length
      && detail.items.every(item =>
        item.units.length === item.quantity
        && item.units.every(unit => unit.status === 'locado' && conditions[unit.id]),
      ),
  )
  const payload = () => ({
    actualReturnDate,
    items:
      detail?.items.map(item => ({
        equipmentId: item.equipmentId,
        units: item.units.map(unit => ({
          equipmentUnitId: unit.id,
          condition: conditions[unit.id],
        })),
      })) ?? [],
  })
  const open = async (id: string) => {
    setBusy(true)
    setDetail(null)
    setSuccess('')
    setError('')
    setReview(false)
    setSelected(id)
    try {
      const returnDetail = await api.get<Detail>(`/returns/${id}`)
      setDetail(returnDetail)
      setConditions(Object.fromEntries(returnDetail.items.flatMap(item =>
        item.units.map(unit => [unit.id, 'bom' as const]),
      )))
      if (returnDetail.items.some(item => item.units.length !== item.quantity)) {
        setError('Esta locação não tem todas as unidades associadas. Revise a migração do estoque antes de concluir a vistoria.')
      }
      setActualReturnDate(new Date().toLocaleDateString('en-CA'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar a locação.')
      setSelected('')
    } finally {
      setBusy(false)
    }
  }
  const showReview = async () => {
    if (!assessed) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/returns/${selected}/preview`, payload())
      setReview(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível validar a vistoria.')
    } finally {
      setBusy(false)
    }
  }
  const complete = async () => {
    if (!detail || !assessed || !review) return
    setBusy(true)
    setError('')
    try {
      const receipt = await api.post<{ message: string }>(
        `/returns/${selected}/complete`,
        payload(),
      )
      setSuccess(receipt.message)
      setDetail(null)
      setSelected('')
      setReview(false)
      await Promise.all(
        ['pending-returns', 'rentals', 'rental-options', 'equipments'].map(key =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível concluir a devolução.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="page-title">Devolução e Vistoria de Equipamentos</h1>
        <p className="mt-1 text-sm text-slate-500">
          Confira os itens devolvidos e atualize sua condição no estoque.
        </p>
      </header>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-semibold text-slate-900">Locações pendentes de devolução</h2>
        </div>
        {pending.isLoading ? (
          <p className="p-5 text-slate-500">Carregando...</p>
        ) : pending.isError ? (
          <p className="p-5 text-rose-600">
            {pending.error instanceof Error
              ? pending.error.message
              : 'Não foi possível consultar as locações.'}
          </p>
        ) : (
          <div className="space-y-2 p-4">
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <label className="block text-sm font-medium text-slate-700">
                Cliente
                <input
                  className="input mt-1 block"
                  placeholder="Buscar por nome ou CPF/CNPJ"
                  type="search"
                  value={customerSearch}
                  onChange={event => setCustomerSearch(event.target.value)}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Data prevista para devolução
                <input
                  className="input mt-1 block"
                  type="date"
                  value={expectedReturnDate}
                  onChange={event => setExpectedReturnDate(event.target.value)}
                />
              </label>
              <ClearFiltersButton
                disabled={!customerSearch && !expectedReturnDate}
                onClick={() => {
                  setCustomerSearch('')
                  setExpectedReturnDate('')
                }}
              />
            </div>
            {filteredPending.map(rental => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
                key={rental.id}
              >
                <div>
                  <p className="font-medium text-slate-900">{rental.customerName}</p>
                  <p className="text-sm text-slate-500">
                    Documento: {formatTaxDocument(
                      rental.customerDocument,
                      rental.customerDocument.length > 11 ? 'CNPJ' : 'CPF',
                    )}
                    {' · '}Retirada: {formatDate(rental.pickupDate)}
                    {' · '}Prevista: {formatDate(rental.expectedReturnDate)}
                    {' · '}{rental.itemCount} unidade(s)
                  </p>
                </div>
                <button
                  className="button-primary"
                  disabled={busy}
                  onClick={() => void open(rental.id)}
                  type="button"
                >
                  Vistoriar devolução
                </button>
              </div>
            ))}
            {!filteredPending.length && (
              <p className="p-2 text-sm text-slate-500">
                {pending.data?.length
                  ? 'Nenhuma locação corresponde à pesquisa.'
                  : 'Não há locações pendentes.'}
              </p>
            )}
          </div>
        )}
      </div>

      {detail && (
        <div className="card space-y-4 p-5">
          <h2 className="font-semibold text-slate-900">
            {review ? 'Resumo da devolução' : 'Conferência'} - {String(detail.rental.customerName)}
          </h2>
          <label className="block max-w-xs text-sm font-medium text-slate-700">
            Data real da devolução
            <input
              className="input mt-2"
              disabled={busy || review}
              onChange={event => setActualReturnDate(event.target.value)}
              type="date"
              value={actualReturnDate}
            />
          </label>
          <div className="space-y-3">
            {detail.items.map(item => (
              <div
                className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-[1fr_220px] md:items-center"
                key={item.equipmentId}
              >
                <div>
                  <p className="font-medium text-slate-900">{item.name}</p>
                  <p className="text-sm text-slate-500">
                    {item.code} · {item.categoryName}
                    {' · '}{item.quantity} unidade(s)
                  </p>
                </div>
                <label className="block text-sm font-medium text-slate-700">
                  Estado de conservação
                  <div className="mt-2 space-y-2">
                    {item.units.map(unit => (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3" key={unit.id}>
                        <span className="font-mono text-xs text-slate-700">{unit.code}</span>
                        {review ? (
                          <span className="text-sm font-normal text-slate-900">
                            {conditions[unit.id] === 'danificado' ? 'Danificada · manutenção' : 'Íntegra · disponível'}
                          </span>
                        ) : (
                          <select
                            className="input max-w-xs"
                            disabled={busy}
                            onChange={event => {
                              if (event.target.value === 'bom' || event.target.value === 'danificado') {
                                setConditions(old => ({ ...old, [unit.id]: event.target.value as ReturnCondition }))
                              }
                            }}
                            value={conditions[unit.id] ?? ''}
                          >
                            <option value="bom">Íntegra · disponível</option>
                            <option value="danificado">Danificada · manutenção</option>
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </label>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="button-secondary"
              disabled={busy}
              onClick={() => {
                if (review) setReview(false)
                else {
                  setDetail(null)
                  setSelected('')
                }
              }}
              type="button"
            >
              {review ? 'Voltar' : 'Cancelar'}
            </button>
            {review ? (
              <Tooltip content={!user?.hasActiveEmployee
                ? 'Concluir a devolução exige um usuário vinculado a um funcionário ativo.'
                : undefined}
              >
                <button
                  className="button-primary"
                  disabled={busy || !user?.hasActiveEmployee}
                  onClick={() => void complete()}
                  type="button"
                >
                  {busy ? 'Concluindo...' : 'Confirmar recebimento'}
                </button>
              </Tooltip>
            ) : (
              <button
                className="button-primary"
                disabled={busy || !assessed}
                onClick={() => void showReview()}
                type="button"
              >
                {busy ? 'Validando...' : 'Visualizar resumo'}
              </button>
            )}
          </div>
        </div>
      )}

      {success && <p className="text-sm text-emerald-700" role="status">{success}</p>}
      {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}
    </section>
  )
}
