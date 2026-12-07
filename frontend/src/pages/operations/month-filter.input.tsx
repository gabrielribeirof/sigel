import { isMonthFilterValid } from './month-filter.utils'

type MonthFilterInputProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}

export function MonthFilterInput({ id, label, value, onChange }: MonthFilterInputProps) {
  const invalid = !isMonthFilterValid(value)

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
        <input
          aria-describedby={invalid ? `${id}-error` : undefined}
          aria-invalid={invalid}
          className="input mt-1 block max-w-56"
          id={id}
          inputMode="numeric"
          maxLength={7}
          placeholder="AAAA-MM"
          type="text"
          value={value}
          onChange={event => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 6)
            onChange(digits.length > 4 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits)
          }}
        />
      </label>
      {invalid && (
        <p className="mt-1 text-xs text-rose-600" id={`${id}-error`} role="alert">
          Informe o mês no formato AAAA-MM.
        </p>
      )}
    </div>
  )
}
