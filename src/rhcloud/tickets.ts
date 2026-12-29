import { failure, requireObject, requireObjects, toInt } from './json'
import { ask, postToPanel } from './request'

/*
 * Support tickets of the panel. It allows one open ticket at a time and no second message before an
 * answer.
 */

export interface Ticket {
  id: number
  subject: string
  closed: boolean
  /** Support wrote last. */
  answered: boolean
  /** Unix seconds. */
  createdAt: number
}

export interface TicketMessage {
  id: number
  mine: boolean
  text: string
  createdAt: number
}

export interface Conversation {
  ticket: Ticket
  messages: TicketMessage[]
}

const FETCH_PATH = '/api/v1/user/ticket/fetch'

/** The panel wants a level: 0 low, 1 medium, 2 high. */
const LEVEL = '1'

const parseTicket = (json: Record<string, any>): Ticket => ({
  id: toInt(json.id),
  subject: String(json.subject ?? ''),
  closed: toInt(json.status) !== 0,
  answered: toInt(json.reply_status) === 1,
  createdAt: toInt(json.created_at),
})

export const canReply = ({ ticket, messages }: Conversation) =>
  !ticket.closed && messages.at(-1)?.mine === false

/** Newest first. */
export const fetchTickets = async (token: string) =>
  requireObjects(await ask(FETCH_PATH, { token })).map(parseTicket)

export const fetchTicket = async (
  token: string,
  id: number,
): Promise<Conversation> => {
  const root = await ask(`${FETCH_PATH}?id=${id}`, { token })
  const data = requireObject(root)
  if (!Array.isArray(data.message)) throw failure(root)
  return {
    ticket: parseTicket(data),
    messages: data.message.map((item) => ({
      id: toInt(item?.id),
      mine: item?.is_me === true,
      text: String(item?.message ?? '').trim(),
      createdAt: toInt(item?.created_at),
    })),
  }
}

export const createTicket = async (
  token: string,
  subject: string,
  message: string,
) => {
  await postToPanel('/api/v1/user/ticket/save', token, {
    subject,
    level: LEVEL,
    message,
  })
}

export const replyToTicket = async (
  token: string,
  id: number,
  message: string,
) => {
  await postToPanel('/api/v1/user/ticket/reply', token, {
    id: String(id),
    message,
  })
}

export const closeTicket = async (token: string, id: number) => {
  await postToPanel('/api/v1/user/ticket/close', token, { id: String(id) })
}
