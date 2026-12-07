import { useEffect, type MouseEvent, type ReactNode } from 'react'

type ModalDialogProps = {
  labelledBy: string
  onClose: () => void
  children: ReactNode
  className: string
  isDismissible?: boolean
  overlayClassName?: string
}

export function ModalDialog({
  labelledBy,
  onClose,
  children,
  className,
  isDismissible = true,
  overlayClassName = 'z-10',
}: ModalDialogProps) {
  useEffect(() => {
    if (!isDismissible) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isDismissible, onClose])

  const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    if (isDismissible && event.target === event.currentTarget) onClose()
  }

  return (
    <div
      className={`fixed inset-0 ${overlayClassName} flex items-center justify-center bg-slate-950/50 p-4`}
      onClick={handleOverlayClick}
    >
      <div
        aria-labelledby={labelledBy}
        aria-modal="true"
        className={className}
        role="dialog"
      >
        {children}
      </div>
    </div>
  )
}
