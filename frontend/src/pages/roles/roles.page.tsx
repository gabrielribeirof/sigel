import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../../shared/api/client'
import { Permission, PermissionRequirement } from '../../shared/auth/permissions'
import { usePermissions } from '../../shared/auth/use-permissions'
import { EntityList, type EntityColumn, type EntityRow } from '../shared/entity-list'
import { RoleFormModal, type Permission as PermissionItem, type RoleForm } from './role-form-modal.component'

const ADMINISTRATOR_ROLE_ID = '01900000-0000-7000-8000-000000000001'

function getPermissionLabels(role: EntityRow, permissions: PermissionItem[]): string[] {
  const mask = BigInt(String(role.permissionsMask ?? '0'))
  return permissions
    .filter(({ bit }) => {
      const permission = BigInt(bit)
      return (mask & permission) === permission
    })
    .map(({ keyName }) => keyName)
}

export function RolesPage() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canManageRoles = can(Permission.ManageRoles)
  const canViewPermissions = can(
    PermissionRequirement.any(Permission.ManageRoles, Permission.ManageUsers),
  )
  const [editing, setEditing] = useState<EntityRow | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<EntityRow[]>('/roles') })
  const permissions = useQuery({
    queryKey: ['permissions'],
    queryFn: () => api.get<PermissionItem[]>('/permissions'),
    enabled: canViewPermissions,
  })
  const save = useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: RoleForm }) => {
      const permissionsMask = (permissions.data ?? []).reduce((mask, permission) => values.permissions[permission.key] ? mask | BigInt(permission.bit) : mask, 0n)
      const payload = { name: values.name, permissionsMask: permissionsMask.toString() }
      return id ? api.put<EntityRow>(`/roles/${id}`, payload) : api.post<EntityRow>('/roles', payload)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['roles'] })
      setModalOpen(false)
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/roles/${id}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['roles'] }),
    onError: error => setDeleteError(error instanceof ApiError ? error.message : 'Não foi possível excluir o perfil.'),
  })
  const open = (row?: EntityRow) => {
    if (!canManageRoles || row?.id === ADMINISTRATOR_ROLE_ID) return
    setEditing(row ?? null)
    setModalOpen(true)
    setDeleteError('')
  }
  const columns: EntityColumn[] = [
    {
      id: 'name',
      header: 'Nome',
      accessor: row => row.name,
      cell: row => <span className="block max-w-56 truncate" title={String(row.name)}>{String(row.name)}</span>,
    },
    {
      id: 'permissionsMask',
      header: 'Permissões',
      accessor: row => getPermissionLabels(row, permissions.data ?? []).join(', '),
      cell: row => {
        if (permissions.isLoading) return 'Carregando permissões...'
        if (permissions.isError) return 'Não foi possível carregar as permissões.'
        const labels = getPermissionLabels(row, permissions.data ?? [])
        return labels.length ? (
          <div className="flex max-w-3xl flex-wrap gap-2">
            {labels.map(label => (
              <span
                className="max-w-full whitespace-normal break-words rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700"
                key={label}
              >
                {label}
              </span>
            ))}
          </div>
        ) : 'Nenhuma permissão'
      },
    },
  ]
  return (
    <>
      <EntityList
        canCreate={canManageRoles}
        canDelete={canManageRoles}
        canEdit={canManageRoles}
        columns={columns}
        createLabel="Novo perfil"
        deleteError={deleteError}
        deletingId={remove.isPending ? remove.variables : undefined}
        description="Defina perfis e permissões de acesso."
        isError={roles.isError}
        isLoading={roles.isLoading}
        isProtected={row => row.id === ADMINISTRATOR_ROLE_ID}
        onCreate={() => open()}
        onDelete={row => {
          if (canManageRoles && window.confirm('Remover este perfil?')) {
            setDeleteError('')
            void remove.mutateAsync(String(row.id))
          }
        }}
        onEdit={open}
        protectedMessage="Perfil administrador protegido"
        rows={roles.data ?? []}
        title="Perfis"
      />
      {modalOpen && <RoleFormModal editing={editing} onClose={() => setModalOpen(false)} onSave={async values => { await save.mutateAsync({ id: editing?.id ? String(editing.id) : undefined, values }) }} permissions={permissions.data ?? []} />}
    </>
  )
}
