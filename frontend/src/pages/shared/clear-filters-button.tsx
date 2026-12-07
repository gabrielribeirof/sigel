type ClearFiltersButtonProps = {
  className?: string
  disabled?: boolean
  onClick: () => void
}

export function ClearFiltersButton({ className = '', disabled = false, onClick }: ClearFiltersButtonProps) {
  return (
    <button
      className={`button-secondary ${className}`.trim()}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      Limpar filtros
    </button>
  )
}
