import type { FormEventHandler } from 'react'
import type { DialogProps, PaperProps } from '@mui/material'

// Props that make a Dialog's paper the <form>, so its submit button and Enter key submit the dialog. MUI types a
// dialog's paper as a div and leaves `component` out, so the form's props are fitted to that type here, in one place.
export const formPaper = ({ onSubmit }: { onSubmit: FormEventHandler<HTMLFormElement> }): DialogProps["PaperProps"] => {
  const props: PaperProps<'form'> & { component: 'form' } = { component: 'form', onSubmit }
  return props as unknown as DialogProps["PaperProps"]
}
