import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ThemeControl } from '../../components/Shell'
import { Button, Field, Heading, Logo, Panel } from '../../components/ui'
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
  const [showPassword, setShowPassword] = useState(false)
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
      if (!purpose) setMessage('Email confirmed. A platform operator must approve your setup before access.')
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
      history.replaceState(history.state, '', reviewerPath)
    })
  const signIn = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      const result = await client.auth.signInWithPassword({
        email: field(values, 'email').trim(),
        password: field(values, 'password'),
      })
      if (result.error) throw new Error('Sign-in failed. Verify your email or check your credentials.')
      setShowPassword(false)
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
      if (result.error) throw new Error('Registration could not be completed. Check your details and try again.')
      setMessage('Check your email for a confirmation link. After confirming it, return to this tab and sign in. Platform access requires operator approval and MFA.')
    })
  }

  const recover = (event: FormEvent<HTMLFormElement>) => {
    const values = formValues(event)
    run(async () => {
      await client.auth.resetPasswordForEmail(field(values, 'email').trim(), {
        redirectTo: window.location.origin + recoveryPath,
      })
      setMessage('If the email can receive recovery links, instructions will arrive shortly.')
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
      history.replaceState(history.state, '', reviewerPath)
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
      setRefresh((value) => value + 1)
    })
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {callbackPending ||
      session === undefined ||
      (session && (access === undefined || checkedToken !== session.access_token)) ? (
        <p role="status">Verifying your session…</p>
      ) : !session ? (
        <div className="stack">
          <form className="stack" onSubmit={signIn}>
            <Field label="Email">
              <input name="email" type="email" autoComplete="username" required />
            </Field>
            <Field label="Password">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
              />
            </Field>
            <Button
              type="button"
              appearance="ghost"
              aria-pressed={showPassword}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? 'Hide password' : 'Show password'}
            </Button>
            <Button type="submit" disabled={busy}>
              Sign in
            </Button>
          </form>
          <details>
            <summary>Register New Account</summary>
            <form className="stack" onSubmit={register}>
              <Field label="Registration email">
                <input name="email" type="email" autoComplete="email" required />
              </Field>
              <Field label="Choose a password">
                <input name="password" type="password" autoComplete="new-password" minLength={12} required />
              </Field>
              <Button type="submit" appearance="outline" disabled={busy}>Create account</Button>
            </form>
          </details>
          <details>
            <summary>Recover your password</summary>
            <form className="stack" onSubmit={recover}>
              <Field label="Recovery email">
                <input name="email" type="email" autoComplete="email" required />
              </Field>
              <Button type="submit" appearance="outline" disabled={busy}>
                Send recovery link
              </Button>
            </form>
          </details>
        </div>
      ) : (
        <div className="stack">
          <Button type="button" appearance="outline" onClick={signOut} disabled={busy}>
            Sign out
          </Button>
          {access === 'denied' ? (
            <p role="alert">This account or session does not have platform access.</p>
          ) : intent && (elevated || (!factor && access === 'setup_pending')) ? (
            <form className="stack" onSubmit={savePassword}>
              <Field label="New password">
                <input
                  name="newPassword"
                  type="password"
                  minLength={12}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Field label="Confirm new password">
                <input
                  name="confirmation"
                  type="password"
                  minLength={12}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Button type="submit" disabled={busy}>
                Save password
              </Button>
            </form>
          ) : !elevated && factor ? (
            <form className="stack" onSubmit={verify}>
              {factor.setupKey && (
                <Field label="Authenticator setup key">
                  <input readOnly value={factor.setupKey} autoComplete="off" />
                </Field>
              )}
              <Field label="Verification code">
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                />
              </Field>
              <Button type="submit" disabled={busy}>
                Verify authenticator
              </Button>
            </form>
          ) : !elevated && access === 'setup_pending' ? (
            <Button type="button" disabled={busy} onClick={enroll}>
              Set up an authenticator
            </Button>
          ) : !elevated ? (
            <p role="alert">
              A verified authenticator is required. Contact the authorized platform operator for recovery.
            </p>
          ) : access === 'setup_pending' ? (
            <>
              <p role="status">MFA is verified. Awaiting operator approval of the platform grant.</p>
              <Button type="button" onClick={() => setRefresh((value) => value + 1)}>
                Check authorization
              </Button>
            </>
          ) : summary ? (
            <section aria-label="Platform operations">
              <Heading title="Platform operations" description="Authorized platform overview." />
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
            </section>
          ) : (
            <p role="status">Loading platform operations…</p>
          )}
        </div>
      )}
    </>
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
      <main id="platform-reviewer-main" className="public-shell public-section auth-width" tabIndex={-1}>
        <Heading title="Platform Super Admin sign-in" description="Private platform administration." />
        <Panel>
          {client ? (
            <Console client={client} />
          ) : (
            <p role="alert">Platform sign-in is unavailable on this site.</p>
          )}
        </Panel>
      </main>
    </div>
  )
}
