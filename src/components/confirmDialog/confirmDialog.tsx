import type { ReactNode } from 'react'
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'

export interface ConfirmDialogProps {
  open: boolean
  title: ReactNode
  children?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  busy?: boolean
  // For a message that only needs acknowledging
  hideCancel?: boolean
  onConfirm: () => void
  onCancel: () => void
}

// Our own "are you sure?" box, in place of the browser's window.confirm. `children` explains what will happen.
// While `busy` (the confirmed action is still running) it can't be dismissed or confirmed again.
export default function ConfirmDialog ({ open, title, children, confirmLabel = "Confirm", cancelLabel = "Cancel", destructive = false, busy = false, hideCancel = false, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onCancel}
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle id="confirm-dialog-title">{title}</DialogTitle>
      <DialogContent>
        <DialogContentText id="confirm-dialog-description" component="div">{children}</DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {!hideCancel && <Button variant="outlined" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>}
        <Button
          variant="contained"
          color={destructive ? "error" : "primary"}
          onClick={onConfirm}
          disabled={busy}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
          autoFocus
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
