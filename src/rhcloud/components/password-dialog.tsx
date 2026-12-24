import { type FormEvent, useId, useState } from 'react'

import { changeAccountPassword } from '../account-model'
import { MIN_PASSWORD_LENGTH } from '../api'

import { Field } from './field'
import { Modal } from './modal'
import { Button } from './ui'

const Form = ({ id, onDone }: { id: string; onDone: () => void }) => {
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (!old) found.old = '请输入当前密码'
    if (next.length < MIN_PASSWORD_LENGTH) found.next = '密码至少 8 位'
    else if (next !== repeat) found.repeat = '两次输入的新密码不一样'
    setErrors(found)
    if (Object.keys(found).length > 0) return
    void changeAccountPassword(old, next)
    onDone()
  }

  return (
    <form
      id={id}
      onSubmit={onSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <Field
        label="当前密码"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={old}
        error={errors.old}
        onChange={(event) => setOld(event.target.value)}
      />
      <Field
        label="新密码，至少 8 位"
        type="password"
        autoComplete="new-password"
        value={next}
        error={errors.next}
        onChange={(event) => setNext(event.target.value)}
      />
      <Field
        label="再输一次新密码"
        type="password"
        autoComplete="new-password"
        value={repeat}
        error={errors.repeat}
        onChange={(event) => setRepeat(event.target.value)}
      />
    </form>
  )
}

export const PasswordDialog = ({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) => {
  const id = useId()
  return (
    <Modal
      open={open}
      title="修改密码"
      onClose={onClose}
      width={420}
      footer={
        <>
          <Button onClick={onClose}>返回</Button>
          <Button type="submit" form={id} variant="primary">
            保存
          </Button>
        </>
      }
    >
      <Form id={id} onDone={onClose} />
    </Modal>
  )
}
