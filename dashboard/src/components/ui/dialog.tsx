import * as DialogPrimitive from '@radix-ui/react-dialog'

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone,
  pending,
  onConfirm,
  onOpenChange,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  tone: 'approve' | 'reject'
  pending: boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content className="dialog-content">
          <DialogPrimitive.Title className="dialog-title">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="dialog-copy">{description}</DialogPrimitive.Description>
          <div className="dialog-actions">
            <DialogPrimitive.Close className="btn ghost" disabled={pending}>
              Cancel
            </DialogPrimitive.Close>
            <button
              type="button"
              className={tone === 'reject' ? 'btn danger' : 'btn primary'}
              disabled={pending}
              onClick={onConfirm}
            >
              {pending ? 'Signing…' : confirmLabel}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
