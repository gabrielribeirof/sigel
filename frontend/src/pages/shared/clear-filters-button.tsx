type ClearFiltersButtonProps = {
  disabled?: boolean
  onClick: () => void
}

export function ClearFiltersButton({ disabled = false, onClick }: ClearFiltersButtonProps) {
  return (
    <button
      className="button-secondary"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      Limpar filtros
    </button>
  )
}
