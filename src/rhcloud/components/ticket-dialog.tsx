import { CircularProgress } from '@mui/material'
import dayjs from 'dayjs'
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'

import { askConfirm } from '../confirm'
import { SIZE, useRhTokens } from '../theme'
import {
  closeCurrentTicket,
  closeTickets,
  reloadTickets,
  sendReply,
  showTicket,
  showTicketList,
  submitTicket,
  ticketState,
  writeTicket,
} from '../ticket-model'
import { canReply, type Conversation, type Ticket } from '../tickets'

import { Field } from './field'
import { Modal } from './modal'
import { Button, LinkButton } from './ui'

const statusOf = ({ closed, answered }: Ticket) =>
  closed ? '已关闭' : answered ? '已回复' : '待回复'

const useTextArea = (): CSSProperties => {
  const t = useRhTokens()
  return {
    boxSizing: 'border-box',
    width: '100%',
    padding: '10px 14px',
    borderRadius: 10,
    border: `1px solid ${t.inputBorder}`,
    font: 'inherit',
    fontWeight: 400,
    fontSize: 15,
    lineHeight: 1.6,
    color: t.text,
    background: t.surface,
    outlineColor: t.primary,
    resize: 'none',
  }
}

const TicketRow = ({ ticket, first }: { ticket: Ticket; first: boolean }) => {
  const t = useRhTokens()
  const news = !ticket.closed && ticket.answered
  return (
    <button
      type="button"
      className="rh-link"
      onClick={() => showTicket(ticket)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: SIZE.gap,
        minHeight: 56,
        padding: 0,
        border: 0,
        borderTop: first ? 0 : `1px solid ${t.divider}`,
        background: 'transparent',
        font: 'inherit',
        textAlign: 'left',
        color: 'inherit',
        cursor: 'pointer',
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 600,
          }}
        >
          {ticket.subject}
        </span>
        <span style={{ fontSize: 13, color: t.text2 }}>
          {dayjs(ticket.createdAt * 1000).format('YYYY-MM-DD')}
        </span>
      </span>
      <span
        style={{ color: news ? t.link : t.text2, fontWeight: news ? 600 : 400 }}
      >
        {statusOf(ticket)} ›
      </span>
    </button>
  )
}

const NewTicket = ({ id }: { id: string }) => {
  const area = useTextArea()
  const textId = useId()
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (subject.trim() && message.trim())
      void submitTicket(subject.trim(), message.trim())
  }
  return (
    <form
      id={id}
      onSubmit={onSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <Field
        label="主题"
        autoFocus
        required
        maxLength={100}
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          fontWeight: 600,
        }}
      >
        <label htmlFor={textId}>问题描述</label>
        <textarea
          id={textId}
          required
          rows={6}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          style={area}
        />
      </div>
    </form>
  )
}

const Messages = ({ messages }: { messages: Conversation['messages'] }) => {
  const t = useRhTokens()
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        minHeight: 0,
        maxHeight: 300,
        overflowY: 'auto',
      }}
    >
      {messages.map(({ id, mine, text, createdAt }) => (
        <div
          key={id}
          style={{
            alignSelf: mine ? 'flex-end' : 'flex-start',
            maxWidth: '80%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: mine ? 'flex-end' : 'flex-start',
            gap: 4,
          }}
        >
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: mine ? t.primary : t.neutralChip,
              color: mine ? t.onPrimary : t.text,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              userSelect: 'text',
            }}
          >
            {text}
          </div>
          <span style={{ fontSize: 12, color: t.text2 }}>
            {dayjs(createdAt * 1000).format('YYYY-MM-DD HH:mm')}
          </span>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  )
}

const Reply = ({ id }: { id: string }) => {
  const area = useTextArea()
  const [text, setText] = useState('')
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (text.trim()) void sendReply(text.trim())
  }
  return (
    <form id={id} onSubmit={onSubmit}>
      <textarea
        aria-label="回复内容"
        placeholder="回复内容"
        required
        rows={3}
        value={text}
        onChange={(event) => setText(event.target.value)}
        style={area}
      />
    </form>
  )
}

const confirmClose = async () => {
  const confirmed = await askConfirm({
    title: '关闭工单',
    message: '关闭后不能继续回复，如有其他问题可新建工单。',
    confirmLabel: '关闭工单',
  })
  if (confirmed) void closeCurrentTicket()
}

/** Support tickets: the list, one conversation, or the form for a new one. */
export const TicketDialog = () => {
  const t = useRhTokens()
  const formId = useId()
  const { open, tickets, current, conversation, writing, busy, error } =
    ticketState.useValue()
  const loading = busy && !writing && !(current ? conversation : tickets)
  const replying = conversation !== null && canReply(conversation)
  const hasOpen = tickets?.some((ticket) => !ticket.closed)

  const back = <Button onClick={showTicketList}>返回</Button>
  const footer = writing ? (
    <>
      {back}
      <Button type="submit" form={formId} variant="primary" loading={busy}>
        提交
      </Button>
    </>
  ) : current ? (
    <>
      {back}
      {conversation && !conversation.ticket.closed && (
        <Button disabled={busy} onClick={() => void confirmClose()}>
          关闭工单
        </Button>
      )}
      {replying && (
        <Button type="submit" form={formId} variant="primary" loading={busy}>
          发送
        </Button>
      )}
    </>
  ) : tickets && !hasOpen ? (
    <Button variant="primary" onClick={writeTicket}>
      新建工单
    </Button>
  ) : undefined

  return (
    <Modal
      open={open}
      title={writing ? '新建工单' : (current?.subject ?? '工单')}
      onClose={closeTickets}
      width={540}
      footer={footer}
    >
      {loading && (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <CircularProgress size={22} />
        </div>
      )}
      {writing ? (
        <NewTicket id={formId} />
      ) : current ? (
        conversation && (
          <>
            <Messages messages={conversation.messages} />
            <div style={{ fontSize: 13, color: t.text2 }}>
              {conversation.ticket.closed
                ? '工单已关闭。'
                : replying
                  ? '如问题仍未解决，可继续回复。'
                  : '已提交，客服回复后会发送邮件通知。'}
            </div>
            {replying && (
              <Reply key={conversation.messages.length} id={formId} />
            )}
          </>
        )
      ) : tickets?.length === 0 ? (
        <div style={{ color: t.text2 }}>
          暂无工单。如遇到问题可新建工单，客服回复后会发送邮件通知。
        </div>
      ) : (
        tickets && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {tickets.map((ticket, index) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  first={index === 0}
                />
              ))}
            </div>
            {hasOpen && (
              <div style={{ fontSize: 13, color: t.text2 }}>
                当前工单关闭后才能新建工单。
              </div>
            )}
          </>
        )
      )}
      {error && (
        <div role="alert" className="rh-fade" style={{ color: t.bad }}>
          {error}
          {!writing && (
            <LinkButton onClick={reloadTickets} style={{ marginLeft: 8 }}>
              重试
            </LinkButton>
          )}
        </div>
      )}
    </Modal>
  )
}
