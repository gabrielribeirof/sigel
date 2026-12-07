import { useId, type FormEvent, type ReactNode } from 'react'
import { ModalDialog } from '../../shared/ui/modal-dialog'

type FormModalProps = {
  title: string
  serverError: string
  isSubmitting: boolean
  noValidate?: boolean
  onClose: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  children: ReactNode
}

export function FormModal({
  title,
  serverError,
  isSubmitting,
  noValidate = true,
  onClose,
  onSubmit,
  children,
}: FormModalProps) {
  const titleId = useId()

  return (
    <ModalDialog
      className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl bg-white shadow-2xl"
      isDismissible={!isSubmitting}
      labelledBy={titleId}
      onClose={onClose}
    >
      <form
        className="space-y-4 p-6"
        noValidate={noValidate}
        onSubmit={onSubmit}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold" id={titleId}>{title}</h2>
          <button aria-label="Fechar" className="text-2xl text-slate-400 disabled:cursor-not-allowed" disabled={isSubmitting} onClick={onClose} type="button">
            ×
          </button>
        </div>
        {serverError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{serverError}</div>}
        {children}
        <div className="flex justify-end gap-3 pt-2">
          <button className="button-secondary" disabled={isSubmitting} onClick={onClose} type="button">
            Cancelar
          </button>
          <button className="button-primary" disabled={isSubmitting} type="submit">
            {isSubmitting ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}
