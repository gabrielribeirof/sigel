import type { FormEvent } from 'react'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Permission, PermissionRequirement } from '../../shared/auth/permissions'
import {
  formatCurrencyBRL,
  formatCurrencyInputValue,
  formatDate,
  formatEquipmentStatus,
  formatPercentage,
  formatPercentageInput,
  formatPercentageInputValue,
  parseCurrencyInput,
} from '../../shared/formatters'
import { usePermissions } from '../../shared/auth/use-permissions'
import { EntityList, type EntityColumn, type EntityRow } from '../shared/entity-list'
import { FormModal } from '../shared/form-modal'

type CatalogKind = 'categories' | 'equipments' | 'promotions'
type CatalogRecord = Record<string, unknown> & { id: string }
type CatalogFormValues = Record<string, unknown>
type CatalogField = {
  key: string
  label: string
  kind?: 'number' | 'date' | 'select' | 'textarea'
  options?: string[]
  required?: boolean
}

const definitions: Record<CatalogKind, { title: string; fields: CatalogField[] }> = {
  categories: {
    title: 'Categorias',
    fields: [
      { key: 'name', label: 'Nome', required: true },
      { key: 'description', label: 'Descrição', kind: 'textarea' },
    ],
  },
  equipments: {
    title: 'Equipamentos',
    fields: [
      { key: 'code', label: 'Código único', required: true },
      { key: 'name', label: 'Nome', required: true },
      { key: 'categoryId', label: 'Categoria', kind: 'select', required: true },
      { key: 'dailyRate', label: 'Valor da diária (R$)', kind: 'number', required: true },
      {
        key: 'status',
        label: 'Situação',
        kind: 'select',
        options: ['disponivel', 'locado', 'manutencao', 'baixado'],
        required: true,
      },
      { key: 'storageInstructions', label: 'Armazenamento e manuseio', kind: 'textarea' },
    ],
  },
  promotions: {
    title: 'Pacotes promocionais',
    fields: [
      { key: 'name', label: 'Nome', required: true },
      { key: 'startDate', label: 'Início', kind: 'date', required: true },
      { key: 'endDate', label: 'Fim', kind: 'date', required: true },
      { key: 'discountPercent', label: 'Desconto (%)', kind: 'number', required: true },
      { key: 'rentalTarget', label: 'Meta de locações', kind: 'number', required: true },
      { key: 'equipmentIds', label: 'Equipamentos incluídos', kind: 'select' },
    ],
  },
}

const catalogPermissions: Record<CatalogKind, PermissionRequirement> = {
  categories: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageCategories),
  equipments: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageEquipments),
  promotions: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManagePromotions),
}

export function CatalogPage({ kind }: { kind: CatalogKind }) {
  const config = definitions[kind]
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canManage = can(catalogPermissions[kind])
  const [editing, setEditing] = useState<CatalogRecord | null>(null)
  const [form, setForm] = useState<CatalogFormValues | null>(null)
  const [formError, setFormError] = useState('')
  const [deleteError, setDeleteError] = useState('')

  const records = useQuery({
    queryKey: [kind],
    queryFn: () => api.get<CatalogRecord[]>(`/${kind}`),
  })
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<CatalogRecord[]>('/categories'),
  })
  const equipments = useQuery({
    queryKey: ['equipments'],
    queryFn: () => api.get<CatalogRecord[]>('/equipments'),
  })

  const save = useMutation({
    mutationFn: ({ id, values }: { id?: string; values: CatalogFormValues }) => {
      const data = { ...values }
      delete data.id
      if (kind === 'promotions' && !Array.isArray(data.equipmentIds)) data.equipmentIds = []
      if (kind === 'promotions' && typeof data.discountPercent === 'string') {
        data.discountPercent = Number(data.discountPercent.replace(',', '.'))
      }
      return id ? api.put(`/${kind}/${id}`, data) : api.post(`/${kind}`, data)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [kind] })
      if (kind === 'categories') await queryClient.invalidateQueries({ queryKey: ['categories'] })
      if (kind === 'equipments') await queryClient.invalidateQueries({ queryKey: ['equipments'] })
      setForm(null)
    },
    onError: error => {
      setFormError(error instanceof Error ? error.message : 'Falha ao salvar.')
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/${kind}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [kind] }),
    onError: error => {
      setDeleteError(error instanceof Error ? error.message : 'Não foi possível excluir.')
    },
  })

  const open = (row?: CatalogRecord) => {
    if (!canManage) return
    setEditing(row ?? null)
    const initialForm: CatalogFormValues = row
      ? { ...row, equipmentIds: Array.isArray(row.equipmentIds) ? row.equipmentIds : [] }
      : { status: 'disponivel', equipmentIds: [] }
    if (kind === 'promotions' && row) {
      initialForm.discountPercent = formatPercentageInputValue(row.discountPercent)
    }
    setForm(initialForm)
    setFormError('')
    setDeleteError('')
  }
  const updateField = (key: string, value: unknown) => {
    setForm(current => (current ? { ...current, [key]: value } : current))
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (form && canManage) {
      setFormError('')
      save.mutate({
        id: editing?.id,
        values: form,
      })
    }
  }
  const columns: EntityColumn[] = config.fields
    .filter(field => field.key !== 'equipmentIds')
    .map(field => ({
      id: field.key,
      header: field.label,
      accessor: row => row[field.key],
      cell: row => {
        const value = row[field.key]
        if (field.key === 'dailyRate') return formatCurrencyBRL(String(value ?? ''))
        if (field.key === 'discountPercent') return formatPercentage(String(value ?? ''))
        if (field.key === 'status') return formatEquipmentStatus(String(value ?? ''))
        if (field.kind === 'date') return formatDate(value)
        return String(value ?? '')
      },
    }))
  const rows: EntityRow[] = (records.data ?? []).map(record => {
    const row: EntityRow = { id: record.id }
    config.fields
      .filter(field => field.key !== 'equipmentIds')
      .forEach(field => {
        const value =
          field.key === 'categoryId'
            ? categories.data?.find(category => category.id === record.categoryId)?.name ??
              record.categoryId
            : record[field.key]
        row[field.key] = value == null ? '' : String(value)
      })
    return row
  })

  return (
    <>
      <EntityList
        canCreate={canManage}
        canDelete={canManage}
        canEdit={canManage}
        columns={columns}
        createLabel="Novo cadastro"
        deleteError={deleteError}
        deletingId={remove.isPending ? remove.variables : undefined}
        description="Cadastre, consulte, edite e exclua registros."
        isError={records.isError}
        isLoading={records.isLoading}
        onCreate={() => open()}
        onDelete={row => {
          if (canManage && window.confirm('Excluir este registro?')) {
            setDeleteError('')
            remove.mutate(String(row.id))
          }
        }}
        onEdit={row => {
          const record = records.data?.find(item => item.id === row.id)
          if (record) open(record)
        }}
        rows={rows}
        title={config.title}
      />
      {form && (
        <FormModal
          isSubmitting={save.isPending}
          noValidate={false}
          onClose={() => setForm(null)}
          onSubmit={submit}
          serverError={formError}
          title={`${editing ? 'Editar' : 'Cadastrar'} - ${config.title}`}
        >
          {config.fields.map(field => (
            <label className="block text-sm font-medium text-slate-700" key={field.key}>
              {field.label}
              {field.key === 'equipmentIds' ? (
                <div className="mt-2 max-h-32 overflow-y-auto rounded-xl border border-slate-300 p-3">
                  {(equipments.data ?? []).map(item => {
                    const selected = Array.isArray(form.equipmentIds)
                      ? (form.equipmentIds as string[]).includes(item.id)
                      : false
                    return (
                      <label className="flex items-center gap-2 py-1 font-normal" key={item.id}>
                        <input
                          checked={selected}
                          onChange={event => {
                            const current = Array.isArray(form.equipmentIds)
                              ? (form.equipmentIds as string[])
                              : []
                            updateField(
                              'equipmentIds',
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter(id => id !== item.id),
                            )
                          }}
                          type="checkbox"
                        />
                        {String(item.name)}
                      </label>
                    )
                  })}
                </div>
              ) : field.kind === 'select' ? (
                <select
                  className="input mt-2"
                  onChange={event => updateField(field.key, event.target.value)}
                  required={field.required}
                  value={String(form[field.key] ?? '')}
                >
                  <option value="">Selecione</option>
                  {(field.key === 'categoryId'
                    ? (categories.data ?? []).map(row => ({
                        value: row.id,
                        label: String(row.name),
                      }))
                    : (field.options ?? []).map(value => ({ value, label: value }))
                  ).map(option => (
                    <option key={option.value} value={option.value}>
                      {field.key === 'status' ? formatEquipmentStatus(option.label) : option.label}
                    </option>
                  ))}
                </select>
              ) : field.kind === 'textarea' ? (
                <textarea
                  className="input mt-2"
                  onChange={event => updateField(field.key, event.target.value)}
                  value={String(form[field.key] ?? '')}
                />
              ) : (
                <input
                  className="input mt-2"
                  inputMode={field.key === 'dailyRate' || field.key === 'discountPercent' ? 'decimal' : undefined}
                  maxLength={field.key === 'discountPercent' ? 6 : undefined}
                  onChange={event => {
                    if (field.key === 'dailyRate') {
                      updateField(field.key, parseCurrencyInput(event.target.value) ?? '')
                    } else if (field.key === 'discountPercent') {
                      updateField(field.key, formatPercentageInput(event.target.value))
                    } else {
                      updateField(
                        field.key,
                        field.kind === 'number' ? Number(event.target.value) : event.target.value,
                      )
                    }
                  }}
                  pattern={field.key === 'discountPercent'
                    ? '(?:100(?:,0{1,2})?|[0-9]{1,2}(?:,[0-9]{1,2})?)'
                    : undefined}
                  required={field.required}
                  step={
                    field.kind === 'number' && field.key !== 'discountPercent' && field.key !== 'dailyRate'
                      ? '1'
                      : undefined
                  }
                  type={field.key === 'dailyRate' || field.key === 'discountPercent'
                    ? 'text'
                    : field.kind ?? 'text'}
                  value={
                    field.key === 'dailyRate'
                      ? formatCurrencyInputValue(form[field.key])
                      : String(form[field.key] ?? '')
                  }
                />
              )}
            </label>
          ))}
        </FormModal>
      )}
    </>
  )
}
