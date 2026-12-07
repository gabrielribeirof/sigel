import { useQuery } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { usePermissions } from '../../shared/auth/use-permissions'
import { formatCurrencyBRL, formatPercentage } from '../../shared/formatters'

type SummaryRow = Record<string, unknown>
type FinancialTitle = { amount: string; status: string }

function SummaryCard({
  title,
  value,
  description,
  loading,
  error,
}: {
  title: string
  value: string
  description: string
  loading: boolean
  error: boolean
}) {
  return (
    <article className="card p-5">
      <h2 className="text-sm font-medium text-slate-500">{title}</h2>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Carregando...</p>
      ) : error ? (
        <p className="mt-3 text-sm text-rose-600">Não foi possível carregar este indicador.</p>
      ) : (
        <>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </>
      )}
    </article>
  )
}

export function DashboardOverview() {
  const { can } = usePermissions()
  const canViewRentals = can(Permission.RegisterRentals)
  const canViewRequests = can(Permission.ManageAcquisitionRequests)
    || can(Permission.EvaluateAcquisitionRequests)
  const canViewReports = can(Permission.ReadReports)
  const canViewReceivables = can(Permission.ReadFinancialTitles)
    || can(Permission.SettleReceivables)
  const canViewPayables = can(Permission.ReadFinancialTitles)
    || can(Permission.SettlePayables)
  const rentals = useQuery({
    queryKey: ['dashboard', 'rentals'],
    queryFn: () => api.get<SummaryRow[]>('/rentals'),
    enabled: canViewRentals,
  })
  const requests = useQuery({
    queryKey: ['dashboard', 'acquisition-requests'],
    queryFn: () => api.get<SummaryRow[]>('/acquisition-requests'),
    enabled: canViewRequests,
  })
  const stock = useQuery({
    queryKey: ['dashboard', 'stock-position'],
    queryFn: () => api.get<SummaryRow[]>('/reports/stock-position'),
    enabled: canViewReports,
  })
  const receivables = useQuery({
    queryKey: ['dashboard', 'receivables'],
    queryFn: () => api.get<FinancialTitle[]>('/financial-titles?type=receber&status=aberto'),
    enabled: canViewReceivables,
  })
  const payables = useQuery({
    queryKey: ['dashboard', 'payables'],
    queryFn: () => api.get<FinancialTitle[]>('/financial-titles?type=pagar&status=aberto'),
    enabled: canViewPayables,
  })
  const promotions = useQuery({
    queryKey: ['dashboard', 'promotions-performance'],
    queryFn: () => api.get<SummaryRow[]>('/reports/promotions-performance'),
    enabled: canViewReports,
  })

  const openReceivables = (receivables.data ?? [])
    .reduce((total, item) => total + Math.round(Number(item.amount) * 100), 0) / 100
  const openPayables = (payables.data ?? [])
    .reduce((total, item) => total + Math.round(Number(item.amount) * 100), 0) / 100
  const inventory = (stock.data ?? []).reduce<Record<string, number>>((summary, row) => {
    const status = String(row.status)
    summary[status] = (summary[status] ?? 0) + Number(row.quantity)
    return summary
  }, {})
  const latestPromotion = (promotions.data ?? [])[0]
  const hasCards = canViewRentals
    || canViewRequests
    || canViewReports
    || canViewReceivables
    || canViewPayables

  return (
    <section className="space-y-5">
      <header>
        <h1 className="page-title">Visão geral</h1>
        <p className="mt-1 text-sm text-slate-500">
          Indicadores operacionais e financeiros atualizados a partir dos registros do sistema.
        </p>
      </header>
      {hasCards ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {canViewRentals && (
            <SummaryCard
              title="Locações em andamento"
              value={String((rentals.data ?? []).filter(item => item.status === 'pendente').length)}
              description="Contratos aguardando devolução."
              loading={rentals.isLoading}
              error={rentals.isError}
            />
          )}
          {canViewRequests && (
            <SummaryCard
              title="Solicitações de aquisição pendentes"
              value={String((requests.data ?? []).filter(item => item.status === 'pendente').length)}
              description="Solicitações aguardando avaliação."
              loading={requests.isLoading}
              error={requests.isError}
            />
          )}
          {canViewReports && (
            <>
              <SummaryCard
                title="Equipamentos disponíveis"
                value={String(inventory.disponivel ?? 0)}
                description="Unidades disponíveis no estoque."
                loading={stock.isLoading}
                error={stock.isError}
              />
              <SummaryCard
                title="Equipamentos em manutenção"
                value={String(inventory.manutencao ?? 0)}
                description="Unidades aguardando retorno da manutenção."
                loading={stock.isLoading}
                error={stock.isError}
              />
              <SummaryCard
                title="Meta promocional mais recente"
                value={latestPromotion ? formatPercentage(String(latestPromotion.achievement_percent)) : 'N/D'}
                description={latestPromotion
                  ? `${String(latestPromotion.name)}: ${String(latestPromotion.rental_count)} de ${String(latestPromotion.rental_target)} locações.`
                  : 'Nenhum pacote promocional cadastrado.'}
                loading={promotions.isLoading}
                error={promotions.isError}
              />
            </>
          )}
          {canViewReceivables && (
            <SummaryCard
              title="Contas a receber em aberto"
              value={formatCurrencyBRL(openReceivables)}
              description="Total de parcelas de locação pendentes."
              loading={receivables.isLoading}
              error={receivables.isError}
            />
          )}
          {canViewPayables && (
            <SummaryCard
              title="Contas a pagar em aberto"
              value={formatCurrencyBRL(openPayables)}
              description="Total de parcelas de compras pendentes."
              loading={payables.isLoading}
              error={payables.isError}
            />
          )}
        </div>
      ) : (
        <p className="card p-5 text-slate-500">
          Seu perfil ainda não possui permissões para consultar indicadores operacionais.
        </p>
      )}
    </section>
  )
}
