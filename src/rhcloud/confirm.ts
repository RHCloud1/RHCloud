import { createState } from './state'

export interface Question {
  title: string
  message: string
  confirmLabel: string
  /** Null for a message with a single button. */
  cancelLabel?: string | null
  danger?: boolean
}

export const confirmState = createState<{ question: Question | null }>({
  question: null,
})

let answer: ((confirmed: boolean) => void) | null = null

/** Asks in a dialog; false when the user goes back. */
export const askConfirm = (question: Question) =>
  new Promise<boolean>((resolve) => {
    answer?.(false)
    answer = resolve
    confirmState.set({ question })
  })

export const settleConfirm = (confirmed: boolean) => {
  const settle = answer
  answer = null
  confirmState.set({ question: null })
  settle?.(confirmed)
}
