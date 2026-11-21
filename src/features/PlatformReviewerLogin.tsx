import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { ThemeControl } from '../components/Shell'
import { Button, Field, Heading, Logo, Panel } from '../components/ui'

export function PlatformReviewerLogin() {
  const [step, setStep] = useState<'credentials' | 'mfa' | 'complete'>('credentials')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')

  function restart() {
    setVisible(false)
    setError('')
    setStep('credentials')
  }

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
        <Heading
          title="Platform Super Admin sign-in"
          description="Sign-in demonstration. Use sample values only."
        />
        <Panel
          title={
            step === 'credentials'
              ? 'Account details'
              : step === 'mfa'
                ? 'MFA verification'
                : 'Demonstration complete'
          }
        >
          {step === 'credentials' && (
            <form
              className="stack"
              key="credentials"
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                const email = form.elements.namedItem('email') as HTMLInputElement
                const password = form.elements.namedItem('password') as HTMLInputElement
                if (!email.validity.valid || !password.value.trim()) {
                  const invalid = email.validity.valid ? password : email
                  setError(
                    invalid === email ? 'Enter a valid sample email address.' : 'Enter a sample password.',
                  )
                  invalid.focus()
                  return
                }
                form.reset()
                setError('')
                setVisible(false)
                setStep('mfa')
              }}
            >
              <Field label="Email">
                <input
                  name="email"
                  type="email"
                  placeholder="reviewer@example.test"
                  autoComplete="off"
                  required
                />
              </Field>
              <Field label="Password">
                <input
                  name="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Button
                appearance="ghost"
                type="button"
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                {visible ? 'Hide password' : 'Show password'}
              </Button>
              {error && <p role="alert">{error}</p>}
              <button className="button primary">Continue to MFA</button>
            </form>
          )}
          {step === 'mfa' && (
            <form
              className="stack"
              key="mfa"
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                const code = form.elements.namedItem('code') as HTMLInputElement
                if (!code.validity.valid) {
                  setError('Enter a six-digit sample code.')
                  code.focus()
                  return
                }
                form.reset()
                setError('')
                setStep('complete')
              }}
            >
              <p>Enter any six-digit sample code to preview this step.</p>
              <Field label="Verification code">
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                />
              </Field>
              {error && <p role="alert">{error}</p>}
              <div className="button-row">
                <button className="button primary">Preview MFA verification</button>
                <button className="button" type="button" onClick={restart}>
                  Back
                </button>
              </div>
            </form>
          )}
          {step === 'complete' && (
            <div className="stack">
              <ShieldCheck className="accent" size={24} aria-hidden="true" />
              <p role="status">
                Platform access requires server-verified authorization and MFA. Access is unavailable in this
                UI demonstration.
              </p>
              <button className="button" onClick={restart}>
                Restart demonstration
              </button>
            </div>
          )}
        </Panel>
      </main>
    </div>
  )
}
