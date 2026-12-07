import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { usePermissions } from '../../shared/auth/use-permissions'

type Tab = 'requests' | 'entries' | 'reports'
type Row = Record<string, unknown> & { id: string }

export function OperationsPage() {
  const { can } = usePermissions()
  const canManageRequests = can(Permission.ManageAcquisitionRequests)
  const canEvaluateRequests = can(Permission.EvaluateAcquisitionRequests)
  const canManageEntries = can(Permission.ManageStockEntries)
  const canReadReports = can(Permission.ReadReports)
  const canViewRequests = canManageRequests || canEvaluateRequests
  const tabs: Array<{ id: Tab; label: string; visible: boolean }> = [
    { id: 'requests', label: 'Aquisição', visible: canViewRequests },
    { id: 'entries', label: 'Entradas de estoque', visible: canManageEntries },
    { id: 'reports', label: 'Relatórios', visible: canReadReports },
  ]
  const [tab, setTab] = useState<Tab>(
    canViewRequests ? 'requests' : canManageEntries ? 'entries' : 'reports',
  )
  const [equipmentId, setEquipmentId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [justification, setJustification] = useState('')
  const [entryType, setEntryType] = useState('compra')
  const [supplierName, setSupplierName] = useState('')
  const [note, setNote] = useState('')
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
    queryFn: () =>
      api.get<Row[]>(
        `/reports/${report}${report === 'financial-monthly' && month
          ? `?month=${month}`
          : report === 'stock-position' && status
            ? `?status=${status}`
            : ''}`,
      ),
    enabled: tab === 'reports' && canReadReports,
  })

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
      await api.post('/stock-entries', { equipmentId, entryType, quantity, supplierName, note })
      setMessage('Entrada de estoque registrada.')
      await queryClient.invalidateQueries({ queryKey: ['stock-entries'] })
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

  const display = (value: unknown) => (value == null ? '—' : String(value))

  return (
    <section className="space-y-5 p-6">
      <header>
        <h1 className="text-2xl font-bold">Operações e relatórios</h1>
        <p className="text-sm text-slate-500">
          Solicitações internas, entradas de estoque e consultas.
        </p>
      </header>
      <div className="flex flex-wrap gap-2">
        {tabs.filter(item => item.visible).map(item => (
          <button
            className={`rounded px-4 py-2 ${tab === item.id ? 'bg-blue-700 text-white' : 'border bg-white'}`}
            key={item.id}
            onClick={() => setTab(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>
      {message && <p role="status" className="text-sm text-blue-700">{message}</p>}

      {tab === 'requests' && canViewRequests && (
        <div className="space-y-4">
          {canManageRequests && (
            <form
              onSubmit={event => void submitRequest(event)}
              className="space-y-3 rounded border bg-white p-4"
            >
              <h2 className="font-semibold">Registrar solicitação de aquisição</h2>
              <select
                required
                className="w-full rounded border p-2"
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
              <label className="block text-sm">
                Quantidade
                <input
                  min={1}
                  type="number"
                  className="ml-2 rounded border p-2"
                  value={quantity}
                  onChange={event => setQuantity(Number(event.target.value))}
                />
              </label>
              <textarea
                className="w-full rounded border p-2"
                placeholder="Justificativa (opcional)"
                value={justification}
                onChange={event => setJustification(event.target.value)}
              />
              <button className="rounded bg-blue-700 px-4 py-2 text-white" type="submit">
                Enviar solicitação
              </button>
            </form>
          )}
          <div className="rounded border bg-white p-4">
            <h2 className="mb-3 font-semibold">Solicitações pendentes e histórico</h2>
            {requests.isLoading ? (
              <p>Carregando...</p>
            ) : requests.isError ? (
              <p className="text-red-600">Não foi possível carregar as solicitações.</p>
            ) : (
              <>
                {(requests.data ?? []).map(request => (
                  <div
                    key={request.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-t py-3"
                  >
                    <div>
                      <p className="font-medium">
                        {display(request.status)} — {display(request.requested_at)}
                      </p>
                      <p className="text-sm text-slate-500">{display(request.justification)}</p>
                    </div>
                    {canEvaluateRequests && request.status === 'pendente' && (
                      <div className="flex gap-2">
                        <button
                          className="rounded bg-emerald-700 px-3 py-1 text-white"
                          onClick={() => void evaluate(request.id, 'aprovada')}
                          type="button"
                        >
                          Aprovar
                        </button>
                        <button
                          className="rounded bg-red-600 px-3 py-1 text-white"
                          onClick={() => void evaluate(request.id, 'rejeitada')}
                          type="button"
                        >
                          Rejeitar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {!requests.data?.length && <p className="text-slate-500">Nenhuma solicitação.</p>}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'entries' && canManageEntries && (
        <div className="space-y-4">
          <form
            onSubmit={event => void submitEntry(event)}
            className="space-y-3 rounded border bg-white p-4"
          >
            <h2 className="font-semibold">
              Registrar entrada por compra ou retorno de manutenção
            </h2>
            <select
              required
              className="w-full rounded border p-2"
              value={equipmentId}
              onChange={event => setEquipmentId(event.target.value)}
            >
              <option value="">Selecione equipamento</option>
              {(equipments.data ?? []).map(item => (
                <option key={item.id} value={item.id}>
                  {display(item.name)} ({display(item.code)}) — {display(item.status)}
                </option>
              ))}
            </select>
            <select
              className="w-full rounded border p-2"
              value={entryType}
              onChange={event => setEntryType(event.target.value)}
            >
              <option value="compra">Compra</option>
              <option value="retorno_manutencao">Retorno da manutenção</option>
            </select>
            <label className="block text-sm">
              Quantidade
              <input
                type="number"
                min={1}
                className="ml-2 rounded border p-2"
                value={quantity}
                onChange={event => setQuantity(Number(event.target.value))}
              />
            </label>
            <input
              className="w-full rounded border p-2"
              placeholder="Fornecedor (opcional)"
              value={supplierName}
              onChange={event => setSupplierName(event.target.value)}
            />
            <input
              className="w-full rounded border p-2"
              placeholder="Observação / referência"
              value={note}
              onChange={event => setNote(event.target.value)}
            />
            <button className="rounded bg-blue-700 px-4 py-2 text-white" type="submit">
              Registrar entrada
            </button>
          </form>
          <div className="rounded border bg-white p-4">
            <h2 className="font-semibold">Histórico de entradas</h2>
            {entries.isLoading ? (
              <p>Carregando...</p>
            ) : entries.isError ? (
              <p className="text-red-600">Não foi possível carregar as entradas.</p>
            ) : (
              <>
                {(entries.data ?? []).map(entry => (
                  <p className="border-t py-2 text-sm" key={entry.id}>
                    {display(entry.registered_at)} — {display(entry.equipment_name)} —{' '}
                    {display(entry.entry_type)} — qtd. {display(entry.quantity)}
                  </p>
                ))}
                {!entries.data?.length && <p className="text-slate-500">Nenhuma entrada.</p>}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'reports' && canReadReports && (
        <div className="space-y-4 rounded border bg-white p-4">
          <h2 className="font-semibold">Consultas (RF_S11, RF_S12, RF_S13)</h2>
          <div className="flex flex-wrap gap-3">
            <select
              className="rounded border p-2"
              value={report}
              onChange={event => setReport(event.target.value)}
            >
              <option value="financial-monthly">Fluxo financeiro mensal</option>
              <option value="stock-position">Posição de estoque e situação do acervo</option>
              <option value="promotions-performance">Desempenho e metas promocionais</option>
            </select>
            {report === 'financial-monthly' && (
              <input
                type="month"
                className="rounded border p-2"
                value={month}
                onChange={event => setMonth(event.target.value)}
              />
            )}
            {report === 'stock-position' && (
              <select
                className="rounded border p-2"
                value={status}
                onChange={event => setStatus(event.target.value)}
              >
                <option value="">Todas situações</option>
                {['disponivel', 'locado', 'manutencao', 'baixado'].map(itemStatus => (
                  <option key={itemStatus}>{itemStatus}</option>
                ))}
              </select>
            )}
          </div>
          {reportData.isLoading ? (
            <p>Carregando relatório…</p>
          ) : reportData.isError ? (
            <p className="text-red-600">
              Falha ao consultar. Verifique se as migrações foram aplicadas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100">
                  <tr>
                    {Object.keys(reportData.data?.[0] ?? {}).map(key => (
                      <th className="p-2" key={key}>{key}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(reportData.data ?? []).map((row, index) => (
                    <tr className="border-t" key={index}>
                      {Object.keys(row).map(key => (
                        <td className="p-2" key={key}>{display(row[key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reportData.data?.length && (
                <p className="p-3 text-slate-500">Nenhum dado para os filtros selecionados.</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
