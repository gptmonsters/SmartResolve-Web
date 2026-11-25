import { PlatformManagement } from '../management/LocalManagement'
import { ReviewQueue } from '../onboarding/LocalOnboarding'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  KeyRound,
  LockKeyhole,
  Mail,
  MailCheck,
  ShieldCheck,
  ShieldPlus,
  UserRoundPlus,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { ThemeControl } from '../../components/Shell'
import { ActionLink, Button, Logo, Panel } from '../../components/ui'
import { AuthFeedback, AuthInput, AuthScreen } from '../../components/AuthScreen'
import { activationPath, createPlatformClient, recoveryPath, reviewerPath } from './client'

type Client = NonNullable<ReturnType<typeof createPlatformClient>>
type Access = 'denied' | 'mfa_required' | 'setup_pending' | 'authorized'
type Summary = Record<string, Record<string, number | string | null>>
const intentKey = 'smartresolve-platform-password-purpose'
const formValues = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault()
  return new FormData(event.currentTarget)
}
const field = (data: FormData, name: string) => String(data.get(name) ?? '')

function Console({ client }: { client: Client }) {
  const navigate = useNavigate()
  const { pathname, state: routeState } = useLocation()
  const [session, setSession] = useState<Session | null>()
  const [checkedToken, setCheckedToken] = useState<string>()
  const [access, setAccess] = useState<Access>()
  const [summary, setSummary] = useState<Summary>()
  const [factor, setFactor] = useState<{ id: string; setupKey?: string }>()
  const [elevated, setElevated] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [intent, setIntent] = useState(() => sessionStorage.getItem(intentKey))
  const [callbackPending, setCallbackPending] = useState(
    () => [activationPath, recoveryPath].includes(window.location.pathname) && !!window.location.search,
  )

  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_event, value) => setSession(value))
    return () => data.subscription.unsubscribe()
  }, [client])

  useEffect(() => {
    if (!callbackPending) return
    const path = window.location.pathname
    const params = new URLSearchParams(window.location.search)
    useEffect(() => {
    if (summary && pathname !== '/platform-admin') navigate('/platform-admin', { replace: true })
  }, [summary, pathname, navigate])

  const code = params.get('code')
    const hash = params.get('token_hash')
    history.replaceState(history.state, '', path)
    void (async () => {
      const result =
        path === activationPath && hash
          ? await client.auth.verifyOtp({ token_hash: hash, type: 'invite' })
          : (path === recoveryPath || path === activationPath) && code
            ? await client.auth.exchangeCodeForSession(code)
            : null
      if (!result || result.error || !result.data.session) {
        setError(
          path === activationPath && code
            ? 'If this link opened in a different tab, return to the registration tab and sign in with your chosen password.'
            : 'This link is invalid or expired. Open the newest link in the browser where you requested it.',
        )
        return
      }
      const purpose = path === recoveryPath ? 'recovery' : hash ? 'invite' : null
      if (purpose) sessionStorage.setItem(intentKey, purpose)
      else sessionStorage.removeItem(intentKey)
      setIntent(purpose)
      if (!purpose)
        setMessage('Email confirmed. A platform operator must approve your setup before access.')
    })()
      .catch(() => setError('The authentication link could not be verified.'))
      .finally(() => setCallbackPending(false))
  }, [callbackPending, client])

  useEffect(() => {
    if (!session || callbackPending) return
    let active = true
    const load = async () => {
      const identity = await client.auth.getUser(session.access_token)
      if (!active) return
      if (identity.error || !identity.data.user?.email_confirmed_at) {
        setAccess('denied')
        setSummary(undefined)
        setCheckedToken(session.access_token)
        return
      }
      const result = await client.rpc('entry_state')
      if (!active) return
      if (
        result.error ||
        !['denied', 'mfa_required', 'setup_pending', 'authorized'].includes(result.data)
      ) {
        setAccess('denied')
        setSummary(undefined)
        setCheckedToken(session.access_token)
        return
      }
      const state = result.data as Access
      setAccess(state)
      if (state === 'denied') {
        setSummary(undefined)
        setFactor(undefined)
        setCheckedToken(session.access_token)
        return
      }
      const [factors, assurance] = await Promise.all([
        client.auth.mfa.listFactors(),
        client.auth.mfa.getAuthenticatorAssuranceLevel(),
      ])
      if (!active) return
      if (factors.error || assurance.error) throw new Error('Unable to verify MFA status.')
      const actualFactor = factors.data.totp[0]
      const hasAal2 = assurance.data.currentLevel === 'aal2' && !!actualFactor
      setElevated(hasAal2)
      if (actualFactor) setFactor({ id: actualFactor.id })
      if (state === 'authorized' && hasAal2 && !intent) {
        const dashboard = await client.rpc('open_console')
        if (!active) return
        if (dashboard.error) throw new Error('Platform authorization could not be verified.')
        setSummary(dashboard.data as Summary)
      } else setSummary(undefined)
      setCheckedToken(session.access_token)
    }
    const verify = () =>
      void load().catch(() => {
        if (active) {
          setAccess('denied')
          setSummary(undefined)
          setError('Unable to verify platform access.')
          setCheckedToken(session.access_token)
        }
      })
    verify()
    const timer = window.setInterval(verify, 20_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [session, refresh, callbackPending, client, intent])

  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setMessage('')
    void work()
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Please try again.'))
      .finally(() => setBusy(false))
  }
  const signOut = () =>
    run(async () => {
      setSummary(undefined)
      setAccess(undefined)
      setCheckedToken(undefined)
      setFactor(undefined)
      setElevated(false)
      sessionStorage.removeItem(intentKey)
      setIntent(null)
      const result = await client.auth.signOut({ scope: 'local' })
      if (result.error) {
        setRefresh((value) => value + 1)
        throw new Error('Sign-out could not be confirmed. Retry or close this tab.')
      }
      setSession(null)
      navigate(reviewerPath, { replace: true })
    })
  const signIn = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      const result = await client.auth.signInWithPassword({
        email: field(values, 'email').trim(),
        password: field(values, 'password'),
      })
      if (result.error) throw new Error('Sign-in failed. Verify your email or check your credentials.')
    })
  }
  const register = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      const result = await client.auth.signUp({
        email: field(values, 'email').trim(),
        password: field(values, 'password'),
        options: { emailRedirectTo: window.location.origin + activationPath },
      })
      if (result.error)
        throw new Error('Registration could not be completed. Check your details and try again.')
      navigate('/platform-auth/verify-email')
    })
  }

  const recover = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      await client.auth.resetPasswordForEmail(field(values, 'email').trim(), {
        redirectTo: window.location.origin + recoveryPath,
      })
      navigate('/platform-auth/verify-email', { state: { recovery: true } })
    })
  }
  const savePassword = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      const password = field(values, 'newPassword')
      if (password !== field(values, 'confirmation')) throw new Error('Passwords must match.')
      const result = await client.auth.updateUser({ password })
      if (result.error)
        throw new Error('Password could not be updated. Use a unique password that meets the policy.')
      sessionStorage.removeItem(intentKey)
      setIntent(null)
      navigate(reviewerPath, { replace: true })
      setMessage('Password updated.')
    })
  }
  const enroll = () =>
    run(async () => {
      const existing = await client.auth.mfa.listFactors()
      if (existing.error || existing.data.totp.length)
        throw new Error('MFA setup is unavailable. Refresh authorization.')
      for (const entry of existing.data.all) {
        if (entry.factor_type !== 'totp' || entry.status !== 'unverified') continue
        const removed = await client.auth.mfa.unenroll({ factorId: entry.id })
        if (removed.error) throw new Error('Unable to restart an unfinished MFA setup.')
      }
      const result = await client.auth.mfa.enroll({ factorType: 'totp' })
      if (result.error) throw new Error('Authenticator setup was unavailable.')
      setFactor({ id: result.data.id, setupKey: result.data.totp.secret })
    })
  const verify = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    if (!factor) return
    run(async () => {
      const result = await client.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: field(values, 'code'),
      })
      if (result.error) throw new Error('Verification failed. Check your authenticator code and retry.')
      setFactor({ id: factor.id })
      navigate(reviewerPath, { replace: true })
      setRefresh((value) => value + 1)
    })
  }

  const feedback = <AuthFeedback error={error} message={message} busy={busy} />
  const back = (
    <ActionLink to={reviewerPath} appearance="outline">
      <ArrowLeft size={17} aria-hidden="true" /> Back to sign in
    </ActionLink>
  )
  const signOutControl = (
    <Button appearance="outline" onClick={signOut} disabled={busy}>
      Sign out
    </Button>
  )
  const code = (
    <AuthInput
      label="Verification code"
      name="code"
      icon={KeyRound}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
    />
  )

  if (
    callbackPending ||
    session === undefined ||
    (session && (access === undefined || checkedToken !== session.access_token))
  ) {
    return (
      <AuthScreen
        title="Verifying your session"
        description="Checking your platform authorization."
        icon={ShieldCheck}
      >
        <AuthFeedback error={error} message={message} busy />
      </AuthScreen>
    )
  }
  if (!session) {
    if (pathname === '/platform-auth/register') {
      return (
        <AuthScreen
          title="Register New Account"
          description="Create your account and verify your email before platform access can be approved."
          icon={UserRoundPlus}
        >
          <form className="auth-form" onSubmit={register}>
            <AuthInput
              label="Registration email"
              name="email"
              icon={Mail}
              type="email"
              autoComplete="email"
              required
            />
            <AuthInput
              label="Choose a password"
              name="password"
              icon={LockKeyhole}
              type="password"
              autoComplete="new-password"
              minLength={12}
              hint="Use at least 12 characters."
              required
            />
            {feedback}
            <Button appearance="primary" type="submit" disabled={busy}>
              Create account
            </Button>
          </form>
          <nav className="auth-nav" aria-label="Authentication">
            {back}
          </nav>
        </AuthScreen>
      )
    }
    if (pathname === '/platform-auth/forgot-password') {
      return (
        <AuthScreen
          title="Forgot Password"
          description="Enter your account email to receive a secure password reset link."
          icon={KeyRound}
        >
          <form className="auth-form" onSubmit={recover}>
            <AuthInput
              label="Recovery email"
              name="email"
              icon={Mail}
              type="email"
              autoComplete="email"
              required
            />
            {feedback}
            <Button appearance="primary" type="submit" disabled={busy}>
              Send recovery link
            </Button>
          </form>
          <nav className="auth-nav" aria-label="Authentication">
            {back}
          </nav>
        </AuthScreen>
      )
    }
    if (
      pathname === '/platform-auth/verify-email' ||
      pathname === activationPath ||
      pathname === recoveryPath
    ) {
      const recovery = routeState?.recovery === true || pathname === recoveryPath
      return (
        <AuthScreen
          title={pathname === recoveryPath ? 'Reset Password' : 'Email Verification'}
          description={
            recovery
              ? 'Open the recovery link from your email. If you need a new link, request one below.'
              : 'Open the confirmation link in your email, then return here to sign in.'
          }
          icon={MailCheck}
        >
          {feedback}
          <ActionLink to={reviewerPath} appearance="primary">
            Go to sign in
          </ActionLink>
          {recovery && (
            <nav className="auth-nav" aria-label="Authentication">
              <ActionLink to="/platform-auth/forgot-password" appearance="outline">
                Request another link
              </ActionLink>
            </nav>
          )}
        </AuthScreen>
      )
    }
    return (
      <AuthScreen
        title="Platform Super Admin sign-in"
        description="Sign in to your SmartResolve platform account."
        icon={ShieldCheck}
      >
        <form className="auth-form" onSubmit={signIn}>
          <AuthInput label="Email" name="email" icon={Mail} type="email" autoComplete="username" required />
          <AuthInput
            label="Password"
            name="password"
            icon={LockKeyhole}
            type="password"
            autoComplete="current-password"
            required
          />
          {feedback}
          <Button appearance="primary" type="submit" disabled={busy}>
            Sign in
          </Button>
        </form>
        <nav className="auth-nav" aria-label="Account options">
          <ActionLink to="/platform-auth/register" appearance="outline">
            Register New Account
          </ActionLink>
          <ActionLink to="/platform-auth/forgot-password" appearance="outline">
            Forgot Password
          </ActionLink>
        </nav>
      </AuthScreen>
    )
  }

  if (access === 'denied') {
    return (
      <AuthScreen
        title={pathname === activationPath ? 'Email Verification' : 'Platform access unavailable'}
        description="This session does not have platform access. If you just registered, wait for the platform operator to approve your setup."
        icon={ShieldCheck}
      >
        {feedback}
        <div className="auth-form">
          <Button appearance="primary" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>
            Check access
          </Button>
          {signOutControl}
        </div>
      </AuthScreen>
    )
  }
  if (intent && (elevated || (!factor && access === 'setup_pending'))) {
    return (
      <AuthScreen
        title="Reset Password"
        description="Choose a new password for this verified account."
        icon={KeyRound}
      >
        <form className="auth-form" onSubmit={savePassword}>
          <AuthInput
            label="New password"
            name="newPassword"
            icon={LockKeyhole}
            type="password"
            minLength={12}
            autoComplete="new-password"
            hint="Use at least 12 characters."
            required
          />
          <AuthInput
            label="Confirm new password"
            name="confirmation"
            icon={LockKeyhole}
            type="password"
            minLength={12}
            autoComplete="new-password"
            required
          />
          {feedback}
          <Button appearance="primary" type="submit" disabled={busy}>
            Save password
          </Button>
        </form>
        <nav className="auth-nav" aria-label="Session">
          {signOutControl}
        </nav>
      </AuthScreen>
    )
  }
  if (
    !elevated &&
    access === 'setup_pending' &&
    (!factor || (factor.setupKey && pathname !== '/platform-auth/mfa-verify'))
  ) {
    return (
      <AuthScreen
        title="MFA Setup"
        description="Link an authenticator app to protect your platform account."
        icon={ShieldPlus}
      >
        {feedback}
        <div className="auth-form">
          {factor?.setupKey ? (
            <>
              <AuthInput
                label="Authenticator setup key"
                icon={KeyRound}
                readOnly
                value={factor.setupKey}
                autoComplete="off"
                hint="Add this key to your authenticator app as a time-based account. Keep the key private."
              />
              <ActionLink to="/platform-auth/mfa-verify" appearance="primary">
                Continue to verification
              </ActionLink>
            </>
          ) : (
            <Button appearance="primary" disabled={busy} onClick={enroll}>
              Set up an authenticator
            </Button>
          )}
        </div>
        <nav className="auth-nav" aria-label="Session">
          {signOutControl}
        </nav>
      </AuthScreen>
    )
  }
  if (!elevated && factor) {
    return (
      <AuthScreen
        title="MFA Verification"
        description="Enter the six-digit code from your authenticator app."
        icon={ShieldCheck}
      >
        <form className="auth-form" onSubmit={verify}>
          {code}
          {feedback}
          <Button appearance="primary" type="submit" disabled={busy}>
            Verify authenticator
          </Button>
        </form>
        <nav className="auth-nav" aria-label="Session">
          {factor.setupKey && (
            <ActionLink to="/platform-auth/mfa-setup" appearance="outline">
              Back to setup
            </ActionLink>
          )}
          {signOutControl}
        </nav>
      </AuthScreen>
    )
  }
  if (!elevated || access === 'setup_pending') {
    return (
      <AuthScreen
        title={elevated ? 'Setup awaiting approval' : 'Authenticator required'}
        description={
          elevated
            ? 'MFA is verified. An operator must approve your platform grant.'
            : 'Contact the authorized platform operator for authenticator recovery.'
        }
        icon={ShieldCheck}
      >
        {feedback}
        <div className="auth-form">
          <Button appearance="primary" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>
            Check authorization
          </Button>
          {signOutControl}
        </div>
      </AuthScreen>
    )
  }
  return (
    <AuthScreen
      title="Platform operations"
      description="Authorized platform overview."
      icon={ShieldCheck}
      wide
    >
      {feedback}
      {summary ? (
        <div className="content-grid">
          {Object.entries(summary).map(([group, metrics]) => (
            <Panel title={group} key={group}>
              <dl className="details">
                {Object.entries(metrics).map(([name, value]) => (
                  <div key={name}>
                    <dt>{name.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
                    <dd>{value ?? '—'}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          ))}
        </div>
      ) : (
        <AuthFeedback error="" message="" busy />
      )}
      {summary && <PlatformManagement send={async (operation, data = {}) => {
        const result = await client.schema('institution_api' as 'platform_api').rpc('platform_governance', { operation, data })
        if (result.error) throw new Error(result.error.message)
        return result.data
      }} />}
      {summary && <Panel title="Institution applications">
        <ReviewQueue send={async (operation, data = {}) => {
          const result = await client.schema('institution_api' as 'platform_api').rpc('onboarding_request', { operation, data })
          if (result.error || result.data?.error) throw new Error(result.error?.message ?? result.data.error)
          return result.data
        }} />
      </Panel>}
      <nav className="auth-nav" aria-label="Session">
        {signOutControl}
      </nav>
    </AuthScreen>
  )
}

export default function LivePlatformLogin() {
  const [client] = useState(createPlatformClient)
  return (
    <div className="public">
      <a
        className="skip"
        href="#platform-reviewer-main"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('platform-reviewer-main')?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="public-header">
        <div className="public-shell">
          <Logo />
          <ThemeControl />
        </div>
      </header>
      <main id="platform-reviewer-main" className="public-shell platform-auth-main" tabIndex={-1}>
        {client ? (
          <Console client={client} />
        ) : (
          <AuthScreen
            title="Platform Super Admin sign-in"
            description="Private platform administration."
            icon={ShieldCheck}
          >
            <p role="alert">Platform sign-in is unavailable on this site.</p>
          </AuthScreen>
        )}
      </main>
    </div>
  )
}
