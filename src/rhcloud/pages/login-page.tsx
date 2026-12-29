import { type FormEvent, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'

import { checkLine, SubscriptionRequiredError } from '../api'
import { reloadCloudState } from '../cloud-state'
import { AuthLayout } from '../components/auth-layout'
import { Field } from '../components/field'
import { Button, LinkButton } from '../components/ui'
import { hasFreshSession, storage } from '../storage'
import { signIn, syncSubscription } from '../sync'
import { useRhTokens } from '../theme'

const LoginPage = () => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const { state } = useLocation()
  const saved = storage.session
  const [email, setEmail] = useState<string>(
    state?.email || saved?.email || storage.lastEmail,
  )
  const [password, setPassword] = useState(saved?.password ?? '')
  const [remember, setRemember] = useState(storage.rememberPassword)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lineOk, setLineOk] = useState<boolean | null>(null)

  useEffect(() => {
    checkLine()
      .then(() => setLineOk(true))
      .catch(() => setLineOk(false))
  }, [])

  if (hasFreshSession()) return <Navigate to="/" replace />

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !password) {
      setError('请输入邮箱和密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      await signIn(email.trim(), password, remember)
      // A plan problem should not block the login itself; the home page shows it.
      await syncSubscription().catch((err) => {
        if (!(err instanceof SubscriptionRequiredError)) throw err
      })
      reloadCloudState()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="登录账户"
      hint="使用 RHCloud 官网的邮箱和密码"
      onSubmit={onSubmit}
    >
      <Field
        label="邮箱"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Field
        label="密码"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 14,
        }}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            style={{
              width: 18,
              height: 18,
              accentColor: t.primary,
              margin: 0,
            }}
          />
          记住密码
        </label>
        <LinkButton
          onClick={() =>
            navigate('/reset-password', { state: { email: email.trim() } })
          }
        >
          忘记密码？
        </LinkButton>
      </div>
      {error && (
        <div
          role="alert"
          className="rh-fade"
          style={{ fontSize: 14, color: t.bad, lineHeight: 1.5 }}
        >
          {error}
        </div>
      )}
      <Button
        type="submit"
        variant="primary"
        loading={busy}
        style={{ height: 46, flexShrink: 0, fontSize: 16 }}
      >
        {busy ? '正在登录…' : '登录'}
      </Button>
      <div style={{ textAlign: 'center', fontSize: 14, color: t.text2 }}>
        还没有账户？
        <LinkButton
          onClick={() =>
            navigate('/register', { state: { email: email.trim() } })
          }
        >
          注册
        </LinkButton>
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          marginTop: 10,
          fontSize: 12,
          color: t.text2,
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: lineOk === false ? t.warn : lineOk ? t.ok : t.text2,
          }}
        />
        {lineOk === null
          ? '正在检测线路…'
          : lineOk
            ? '线路正常 · 已自动选择最快的服务地址'
            : '暂时连不上 RHCloud，请检查网络'}
      </div>
    </AuthLayout>
  )
}

export default LoginPage
