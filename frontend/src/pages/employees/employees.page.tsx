import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../../shared/api/client'
import { Permission } from '../../shared/auth/permissions'
import { formatEmployeeSector } from '../../shared/employee-sectors'
import { formatDate } from '../../shared/formatters'
import { usePermissions } from '../../shared/auth/use-permissions'
import { EntityList, type EntityColumn, type EntityRow } from '../shared/entity-list'
import { EmployeeFormModal, type EmployeeForm } from './employee-form-modal.component'

type EmployeeRecord = EntityRow & {
  userEmails?: string[]
}

export function EmployeesPage() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canManageEmployees = can(Permission.ManageEmployees)
  const [editing, setEditing] = useState<EntityRow | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const employees = useQuery({ queryKey: ['employees'], queryFn: () => api.get<EmployeeRecord[]>('/employees') })
  const emailsByEmployeeId = new Map(
    (employees.data ?? []).map(employee => [String(employee.id), employee.userEmails ?? []]),
  )
  const rows: EntityRow[] = (employees.data ?? []).map(({ userEmails, ...employee }) => ({
    ...employee,
    userEmails: (userEmails ?? []).join(', '),
  }))
  const save = useMutation({
    mutationFn: ({ id, values }: { id?: string; values: EmployeeForm }) =>
      id ? api.put<EntityRow>(`/employees/${id}`, { ...values, terminationDate: values.terminationDate || null }) : api.post<EntityRow>('/employees', { ...values, terminationDate: values.terminationDate || null }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['employees'] })
      setModalOpen(false)
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/employees/${id}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['employees'] }),
    onError: error => setDeleteError(error instanceof ApiError ? error.message : 'Não foi possível excluir o funcionário.'),
  })
  const open = (row?: EntityRow) => {
    if (!canManageEmployees) return
    setEditing(row ?? null)
    setModalOpen(true)
    setDeleteError('')
  }
  const columns: EntityColumn[] = [
    { id: 'registration', header: 'Matrícula', accessor: row => row.registration, cell: row => String(row.registration) },
    { id: 'name', header: 'Nome', accessor: row => row.name, cell: row => String(row.name) },
    { id: 'sector', header: 'Setor', accessor: row => row.sector, cell: row => formatEmployeeSector(String(row.sector)) },
    {
      id: 'admissionDate',
      header: 'Admissão',
      accessor: row => row.admissionDate,
      cell: row => formatDate(row.admissionDate),
    },
    {
      id: 'users',
      header: 'Usuários',
      accessor: row => row.userEmails ?? '',
      cell: row => {
        const emails = emailsByEmployeeId.get(String(row.id)) ?? []
        if (!emails.length) return null
        return (
          <div className="flex max-w-md flex-wrap gap-2">
            {emails.map(email => (
              <span
                className="max-w-full whitespace-normal break-words rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700"
                key={email}
              >
                {email}
              </span>
            ))}
          </div>
        )
      },
    },
  ]
  return (
    <>
      <EntityList
        canCreate={canManageEmployees}
        canDelete={canManageEmployees}
        canEdit={canManageEmployees}
        columns={columns}
        createLabel="Novo funcionário"
        deleteError={deleteError}
        deletingId={remove.isPending ? remove.variables : undefined}
        description="Cadastre e gerencie os funcionários."
        isError={employees.isError}
        isLoading={employees.isLoading}
        onCreate={() => open()}
        onDelete={row => {
          if (canManageEmployees && window.confirm('Remover este funcionário?')) {
            setDeleteError('')
            void remove.mutateAsync(String(row.id))
          }
        }}
        onEdit={open}
        rows={rows}
        title="Funcionários"
      />
      {modalOpen && <EmployeeFormModal editing={editing} onClose={() => setModalOpen(false)} onSave={async values => { await save.mutateAsync({ id: editing?.id ? String(editing.id) : undefined, values }) }} />}
    </>
  )
}
