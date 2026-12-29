import { UnconfirmedError } from './api'
import { describeError } from './cloud-state'
import { createState } from './state'
import { withFreshToken } from './sync'
import {
  closeTicket,
  type Conversation,
  createTicket,
  fetchTicket,
  fetchTickets,
  replyToTicket,
  type Ticket,
} from './tickets'

interface TicketState {
  open: boolean
  /** Null until they are loaded. */
  tickets: Ticket[] | null
  /** The ticket on screen instead of the list. */
  current: Ticket | null
  conversation: Conversation | null
  /** The form for a new ticket is on screen. */
  writing: boolean
  busy: boolean
  error: string
}

const initial: TicketState = {
  open: false,
  tickets: null,
  current: null,
  conversation: null,
  writing: false,
  busy: false,
  error: '',
}

export const ticketState = createState<TicketState>(initial)

/** Changes with every step the user takes: an answer to an earlier one is no longer wanted. */
let step = 0

export const resetTickets = () => {
  step += 1
  ticketState.set(initial)
}

/** Does `change`, then loads what is on screen again. False when `change` failed. */
const run = async (change?: (token: string) => Promise<void>) => {
  const mine = ++step
  ticketState.set({ busy: true, error: '' })
  let error = ''
  let done = true
  if (change) {
    try {
      await withFreshToken(change)
    } catch (cause) {
      done = false
      error =
        cause instanceof UnconfirmedError
          ? '没有收到服务器的回应，内容可能已经提交。请先查看工单，再决定是否重试。'
          : describeError(cause)
    }
    if (mine !== step) return done
    if (done) ticketState.set({ writing: false })
  }
  const { current } = ticketState.get()
  try {
    if (current) {
      const conversation = await withFreshToken((token) =>
        fetchTicket(token, current.id),
      )
      if (mine === step) ticketState.set({ conversation })
    } else {
      const tickets = await withFreshToken(fetchTickets)
      if (mine === step) ticketState.set({ tickets })
    }
  } catch (cause) {
    error ||= describeError(cause)
  }
  if (mine === step) ticketState.set({ busy: false, error })
  return done
}

export const openTickets = () => {
  ticketState.set({ ...initial, open: true })
  void run()
}

export const closeTickets = () => {
  step += 1
  ticketState.set({ open: false, busy: false })
}

export const showTicket = (ticket: Ticket) => {
  ticketState.set({ current: ticket, conversation: null })
  void run()
}

export const showTicketList = () => {
  ticketState.set({ current: null, conversation: null, writing: false })
  void run()
}

export const writeTicket = () => ticketState.set({ writing: true, error: '' })

export const reloadTickets = () => void run()

export const submitTicket = (subject: string, message: string) =>
  run((token) => createTicket(token, subject, message))

export const sendReply = (message: string) => {
  const { current } = ticketState.get()
  return run(async (token) => {
    if (current) await replyToTicket(token, current.id, message)
  })
}

export const closeCurrentTicket = () => {
  const { current } = ticketState.get()
  return run(async (token) => {
    if (current) await closeTicket(token, current.id)
  })
}
