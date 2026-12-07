import { useId, useState } from 'react'
import { FieldError } from '../../shared/forms/field-error'
import { useDebouncedValue } from '../../shared/forms/use-field-errors'
import type { EntityRow } from './entity-list'

type SearchableSelectProps = {
  label: string
  value: string
  options: EntityRow[]
  onChange: (value: string) => void
  error?: string
  required?: boolean
}

export function SearchableSelect({ label, value, options, onChange, error, required }: SearchableSelectProps) {
  const id = useId()
  const [term, setTerm] = useState('')
  const debouncedTerm = useDebouncedValue(term)
  const filteredOptions =
    debouncedTerm.length < 3
      ? options.slice(0, 8)
      : options.filter(option =>
          String(option.name ?? option.email)
            .toLowerCase()
            .includes(debouncedTerm.toLowerCase()),
        )

  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium text-slate-700" htmlFor={`${id}-search`}>
        Buscar {label.toLowerCase()}
        <input
          className="input mt-1 block"
          id={`${id}-search`}
          onChange={event => setTerm(event.target.value)}
          placeholder="Digite ao menos 3 letras para buscar"
          value={term}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}{required && <span aria-hidden="true" className="text-rose-600"> *</span>}
        <select
          className="input mt-1 block"
          id={id}
          onChange={event => onChange(event.target.value)}
          required={required}
          value={value}
        >
          <option value="">Selecione...</option>
          {filteredOptions.map(option => (
            <option key={String(option.id)} value={String(option.id)}>
              {String(option.name ?? option.email)}
            </option>
          ))}
        </select>
      </label>
      <FieldError message={error} />
    </div>
  )
}
