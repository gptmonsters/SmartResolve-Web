import { ArrowRight, Building2, GraduationCap, Search, UserRoundCog } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ActionLink, Field, Heading, InlineLink, Panel } from '../components/ui'
import { demoRoles, roleNames, type DemoRole } from '../demo/data'
import { useDemo } from '../demo/store'
import { portalPath } from './navigation'

const icons = [GraduationCap, UserRoundCog, Building2]
export function LoginSelection() {
  return (
    <div className="public-shell public-section login-selection">
      <Heading
        title="Choose a workspace"
        description="Explore SmartResolve in Demo Mode with fictional accounts and records."
      />
      <div className="login-grid">
        {demoRoles.map((role, index) => {
          const Icon = icons[index]
          return (
            <Link to={'/login/' + role} key={role} className="panel role-card">
              <span className="stat-icon">
                <Icon size={21} />
              </span>
              <h2>{roleNames[role]}</h2>
              <p>
                {
                  [
                    'Submit and track complaints.',
                    'Manage assigned complaints.',
                    'Review complaints and manage your institution.',
                  ][index]
                }
              </p>
              <strong className="card-action">
                Open sign-in <ArrowRight size={16} aria-hidden="true" />
              </strong>
            </Link>
          )
        })}
      </div>
      <div className="button-row workspace-actions">
        <ActionLink appearance="primary" to="/auth/institution-code">
          <Search size={18} aria-hidden="true" /> Find your institution
        </ActionLink>
        <ActionLink appearance="outline" to="/register">
          <Building2 size={18} aria-hidden="true" /> Register an institution
        </ActionLink>
      </div>
    </div>
  )
}
export function Login({ role }: { role: DemoRole }) {
  const navigate = useNavigate()
  const { setRole } = useDemo()
  const enter = () => {
    setRole(role)
    navigate(portalPath(role))
  }
  return (
    <div className="public-shell public-section auth-width">
      <Heading
        title={roleNames[role] + ' sign-in'}
        description="Demo Mode simulates this workspace. Use sample values only."
      />
      <Panel>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            enter()
          }}
        >
          <Field label="Institution code">
            <input placeholder="NBU" required autoComplete="off" />
          </Field>
          <Field label={role === 'student' ? 'Matric / admission number' : 'Verified email'}>
            <input
              type={role === 'student' ? 'text' : 'email'}
              placeholder={role === 'student' ? 'NU/2025/0142' : 'demo@example.test'}
              required
              autoComplete="off"
            />
          </Field>
          <Field label="Password">
            <input required type="password" autoComplete="new-password" />
          </Field>
          <button className="button primary">Simulate sign-in</button>
          <button className="button" type="button" onClick={enter}>
            Enter demo workspace
          </button>
        </form>
        <div className="button-row auth-links">
          <InlineLink to="/auth/forgot-password">Forgot password?</InlineLink>
          {role === 'student' ? (
            <InlineLink to="/auth/student-activation">Activate account</InlineLink>
          ) : role === 'officer' ? (
            <InlineLink to="/auth/staff-invitation">Accept staff invitation</InlineLink>
          ) : null}
          <InlineLink to="/login">All workspaces</InlineLink>
        </div>
        <details className="auth-links">
          <summary className="support-disclosure">Preview other account screens</summary>
          <div className="button-row">
            {(
              [
                'email-verification',
                'mfa',
                'session-expired',
                'account-suspended',
                'institution-suspended',
              ] as const
            ).map((page) => (
              <InlineLink key={page} to={'/auth/' + page}>
                {authScreens[page][0]}
              </InlineLink>
            ))}
          </div>
        </details>
      </Panel>
    </div>
  )
}
export const authScreens = {
  'institution-code': ['Institution code', 'Enter a code provided by your institution.', 'Find institution'],
  'student-activation': [
    'Activate student account',
    'Enter your institution, admission number, and activation code.',
    'Preview activation',
  ],
  'staff-invitation': [
    'Accept staff invitation',
    'Enter your verified email and sample invitation code.',
    'Preview invitation',
  ],
  'email-verification': [
    'Verify your email',
    'Enter the sample verification code to preview the confirmation.',
    'Preview verification',
  ],
  'forgot-password': [
    'Forgot password',
    'Enter the email associated with your account.',
    'Preview reset request',
  ],
  'reset-password': ['Reset password', 'Choose a sample password and confirm it below.', 'Preview reset'],
  mfa: ['MFA verification', 'Enter a sample six-digit verification code.', 'Preview MFA verification'],
  'session-expired': ['Session expired', 'Return to sign-in to open a new demo session.', 'Back to sign-in'],
  'account-suspended': [
    'Account suspended',
    'Contact support or submit a demo appeal for review.',
    'Open suspension appeal',
  ],
  'institution-suspended': [
    'Institution suspended',
    'An authorized representative can submit an appeal for review.',
    'Open suspension appeal',
  ],
  appeal: [
    'Suspension appeal',
    'Submit a sample appeal to the Platform Super Admin demo queue.',
    'Submit demo appeal',
  ],
} as const
export function AuthScreen({ page }: { page: keyof typeof authScreens }) {
  const { saveRecord } = useDemo()
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [title, description, action] = authScreens[page]
  const suspended = page === 'account-suspended' || page === 'institution-suspended'
  return (
    <div className="public-shell public-section auth-width">
      <Heading title={title} description={description} />
      <Panel>
        {page === 'session-expired' || suspended ? (
          <div className="button-row">
            <Link className="button primary" to={suspended ? '/auth/appeal' : '/login'}>
              {action}
            </Link>
            <InlineLink to="/contact">Contact support</InlineLink>
          </div>
        ) : (
          <form
            className="stack"
            action={(form) => {
              setError('')
              setResult('')
              if (page === 'institution-code') {
                const code = String(form.get('code')).toUpperCase().trim()
                if (code !== 'NBU') {
                  setError('No demo institution matches that code. Try NBU.')
                  return
                }
                setResult('Northbridge University · NBU')
                return
              }
              if (page === 'reset-password' && form.get('password') !== form.get('confirm')) {
                setError('The passwords must match.')
                return
              }
              if (page === 'appeal') {
                saveRecord('appeals', {
                  id: crypto.randomUUID(),
                  name: String(form.get('name')),
                  detail: String(form.get('reason')),
                  status: 'Pending review',
                })
                setResult('Demo appeal added to the review queue.')
                return
              }
              setResult('Demo step complete. Account and email changes require a backend.')
            }}
          >
            {(page === 'institution-code' || page === 'student-activation') && (
              <Field label="Institution code">
                <input required name="code" placeholder="NBU" />
              </Field>
            )}
            {page === 'student-activation' && (
              <Field label="Matric / admission number">
                <input required />
              </Field>
            )}
            {['forgot-password', 'staff-invitation', 'email-verification', 'appeal'].includes(page) && (
              <Field label="Email address">
                <input type="email" required />
              </Field>
            )}
            {['student-activation', 'staff-invitation', 'email-verification', 'mfa'].includes(page) && (
              <Field label="Verification code">
                <input required inputMode="numeric" pattern="[0-9]{6}" placeholder="Six digits" />
              </Field>
            )}
            {page === 'reset-password' && (
              <>
                <Field label="Sample password">
                  <input name="password" type="password" required minLength={8} />
                </Field>
                <Field label="Confirm sample password">
                  <input name="confirm" type="password" required minLength={8} />
                </Field>
              </>
            )}
            {page === 'appeal' && (
              <>
                <Field label="Institution or account name">
                  <input name="name" required />
                </Field>
                <Field label="Reason for appeal">
                  <textarea name="reason" required minLength={10} />
                </Field>
              </>
            )}
            <button className="button primary">{action}</button>
            {error && <p role="alert">{error}</p>}
            {result && <p role="status">{result}</p>}
            {result && page === 'forgot-password' && (
              <InlineLink to="/auth/reset-password">Open demo reset screen</InlineLink>
            )}
          </form>
        )}
        <div className="auth-links">
          <InlineLink to="/login">Back to workspaces</InlineLink>
        </div>
      </Panel>
    </div>
  )
}
