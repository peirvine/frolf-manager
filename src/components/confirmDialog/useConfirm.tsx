import { useCallback, useState } from 'react'
import ConfirmDialog from './confirmDialog'

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  destructive?: boolean
  hideCancel?: boolean
}

// `await confirm({ title })` opens our dialog and resolves to what was chosen. Render `confirmDialog` once in the
// component that asks.
export default function useConfirm () {
  const [pending, setPending] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null)
  // Kept apart from `pending` so the words stay put while the dialog fades out
  const [open, setOpen] = useState(false)

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => {
    setPending({ options, resolve })
    setOpen(true)
  }), [])

  // In place of window.alert
  const notify = useCallback((title: string, message?: string) => confirm({ title, message, confirmLabel: "OK", hideCancel: true }), [confirm])

  const answer = (ok: boolean) => {
    setOpen(false)
    pending?.resolve(ok)
  }

  const confirmDialog = (
    <ConfirmDialog
      open={open}
      title={pending?.options.title}
      confirmLabel={pending?.options.confirmLabel}
      destructive={pending?.options.destructive}
      hideCancel={pending?.options.hideCancel}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    >
      {pending?.options.message}
    </ConfirmDialog>
  )

  return { confirm, notify, confirmDialog }
}
