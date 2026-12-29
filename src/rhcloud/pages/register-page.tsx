import { type FormEvent, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'

import {
  EmailRegisteredError,
  fetchRegisterConfig,
  MIN_PASSWORD_LENGTH,
  type RegisterConfig,
  sendEmailCode,
  SubscriptionRequiredError,
} from '../api'
import { reloadCloudState } from '../cloud-state'
import { AuthLayout } from '../components/auth-layout'
import { Field } from '../components/field'
import { Button, LinkButton } from '../components/ui'
import { hasFreshSession } from '../storage'
import { signInWithNewPassword, signUp, syncSubscription } from '../sync'
import { useRhTokens } from '../theme'

const RESEND_SECONDS = 60

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** Also sets a new password for a forgotten one: the same form without the invite code. */
const RegisterPage = ({ reset = false }: { reset?: boolean }) => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [email, setEmail] = useState<string>(state?.email ?? '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [config, setConfig] = useState<RegisterConfig | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [registered, setRegistered] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [resendIn, setResendIn] = useState(0)

  useEffect(() => {
    // The rules for new accounts: an existing one may use an email they no longer allow.
    if (reset) return
    // Without an answer the code stays on the form: the panel says what it wants.
    fetchRegisterConfig().then(setConfig, () => {})
  }, [reset])

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn(resendIn - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  if (hasFreshSession()) return <Navigate to="/" replace />

  const asksCode = config?.emailVerify ?? true
  const suffixes = config?.emailSuffixes ?? []

  const emailError = () => {
    const address = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return '邮箱格式不正确'
    return suffixes.length > 0 &&
      !suffixes.some((suffix) => address.endsWith(`@${suffix.toLowerCase()}`))
      ? '不支持这个邮箱，请换一个'
      : ''
  }

  const sendCode = async () => {
    const invalid = emailError()
    setErrors(invalid ? { email: invalid } : {})
    if (invalid) return
    setSending(true)
    try {
      await sendEmailCode(email.trim())
      setNote('验证码已发送，没收到请查看垃圾箱')
      setResendIn(RESEND_SECONDS)
    } catch (error) {
      setErrors({ form: messageOf(error) })
    } finally {
      setSending(false)
    }
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const found: Record<string, string> = {}
    const invalid = emailError()
    if (invalid) found.email = invalid
    if (asksCode && !code.trim()) found.code = '请输入验证码'
    if (password.length < MIN_PASSWORD_LENGTH) found.password = '密码至少 8 位'
    if (config?.inviteRequired && !invite.trim()) found.invite = '请输入邀请码'
    setErrors(found)
    setRegistered(false)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      if (reset)
        await signInWithNewPassword(email.trim(), password, code.trim())
      else
        await signUp(
          email.trim(),
          password,
          asksCode ? code.trim() : '',
          invite.trim(),
        )
      // Without a plan, like a new account, the home page says so and leads to the store.
      await syncSubscription().catch((error) => {
        if (!(error instanceof SubscriptionRequiredError))
          console.warn('[rhcloud] first sync failed', error)
      })
      reloadCloudState()
      navigate('/', { replace: true })
    } catch (error) {
      if (error instanceof EmailRegisteredError) setRegistered(true)
      else setErrors({ form: messageOf(error) })
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title={reset ? '重设密码' : '注册账户'}
      hint={
        reset
          ? '验证码会发到你的注册邮箱，改好后自动登录'
          : suffixes.length > 0
            ? `支持的邮箱：${suffixes.join('、')}`
            : '注册后自动登录，选好套餐就能连接'
      }
      onSubmit={onSubmit}
    >
      <Field
        label="邮箱"
        type="email"
        autoComplete="username"
        value={email}
        error={errors.email}
        disabled={busy}
        onChange={(event) => setEmail(event.target.value)}
      />
      {asksCode && (
        <Field
          label="验证码"
          autoComplete="one-time-code"
          value={code}
          error={errors.code}
          disabled={busy}
          onChange={(event) => setCode(event.target.value)}
          trailing={
            <Button
              loading={sending}
              disabled={resendIn > 0 || busy}
              onClick={() => void sendCode()}
              style={{ height: 44, minWidth: 124 }}
            >
              {resendIn > 0 ? `${resendIn} 秒后重试` : '获取验证码'}
            </Button>
          }
        />
      )}
      {note && (
        <div
          className="rh-fade"
          style={{ marginTop: -8, fontSize: 13, color: t.text2 }}
        >
          {note}
        </div>
      )}
      <Field
        label={reset ? '新密码（至少 8 位）' : '密码（至少 8 位）'}
        type="password"
        autoComplete="new-password"
        value={password}
        error={errors.password}
        disabled={busy}
        onChange={(event) => setPassword(event.target.value)}
      />
      {!reset && (
        <Field
          label={config?.inviteRequired ? '邀请码' : '邀请码（选填）'}
          value={invite}
          error={errors.invite}
          disabled={busy}
          onChange={(event) => setInvite(event.target.value)}
        />
      )}
      {registered && (
        <div
          role="alert"
          className="rh-fade"
          style={{ fontSize: 14, color: t.bad, lineHeight: 1.5 }}
        >
          该邮箱已注册，请直接
          <LinkButton
            onClick={() =>
              navigate('/login', {
                replace: true,
                state: { email: email.trim() },
              })
            }
          >
            登录
          </LinkButton>
          。如忘记密码，可
          <LinkButton
            onClick={() =>
              navigate('/reset-password', { state: { email: email.trim() } })
            }
          >
            重新设置
          </LinkButton>
          。
        </div>
      )}
      {errors.form && (
        <div
          role="alert"
          className="rh-fade"
          style={{ fontSize: 14, color: t.bad, lineHeight: 1.5 }}
        >
          {errors.form}
        </div>
      )}
      <Button
        type="submit"
        variant="primary"
        loading={busy}
        style={{ height: 46, flexShrink: 0, fontSize: 16 }}
      >
        {reset
          ? busy
            ? '正在重设…'
            : '重设密码并登录'
          : busy
            ? '正在注册…'
            : '注册并登录'}
      </Button>
      <div style={{ textAlign: 'center', fontSize: 14, color: t.text2 }}>
        {reset ? '想起来了？' : '已有账户？'}
        <LinkButton onClick={() => navigate('/login', { replace: true })}>
          {reset ? '返回登录' : '登录'}
        </LinkButton>
      </div>
    </AuthLayout>
  )
}

export default RegisterPage
