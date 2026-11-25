import { PlatformManagement } from '../management/LocalManagement'
import { ComplaintNotifications } from '../complaint-workspace/CaseServices'
import type { Session } from '@supabase/supabase-js'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ActionLink, Button, Field, Heading, Panel } from '../../components/ui'
import { StepProgress } from '../Complaints'
import { PublicFrame } from '../Public'
import { localClient, onboardingRequest } from './client'
import { parseStudentCsv, type StudentInput } from './csv'

type Stage = 'register' | 'track' | 'login' | 'review' | 'accept' | 'workspace' | 'callback' | 'reset'
type Tenant = { id: string; name: string; code: string }
type RosterEntry = {
  id: string
  display_name: string
  admission_number: string
  record_status: string
  membership_id: string | null
}
type Member = { id: string; institution_id: string; organization_unit_id: string | null; user_id: string }
type VerificationDocument = { id: string; mimeType: string; bytes: number; status: string }
type Review = { id: string; action: string; reason: string | null }
type Application = {
  id: string
  institution_name: string
  representative_email: string
  status: string
  address: string
  evidence: string | null
  reviews: Review[]
}
type Invitation = {
  id: string
  recipient: string
  accepted_by: string | null
  accepted_at: string | null
  revoked_at: string | null
}
type Batch = { total: number; created: number; errors: { row: number; error: string }[] }
const titles: Record<Stage, string> = {
  register: 'Register your institution',
  track: 'Track an institution application',
  login: 'Sign in to your school workspace',
  review: 'Platform reviewer',
  accept: 'Accept your invitation',
  workspace: 'Choose an institution',
  callback: 'Complete account verification',
  reset: 'Reset password',
}
const client = () => {
  if (!localClient) throw new Error('Onboarding is unavailable.')
  return localClient
}
const redirect = () => new URL('/auth/callback', location.origin).href
const message = (error: unknown) => (error instanceof Error ? error.message : 'Request failed. Try again.')
const payload = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
}

function Workflow({
  children,
}: {
  children: (run: (work: () => Promise<void>) => void, busy: boolean) => ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const run = async (work: () => Promise<void>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(message(failure))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      {error && <p role="alert">{error}</p>}
      {children(run, busy)}
    </div>
  )
}

function AuthForm({
  session,
  recovery,
  canRegister,
}: {
  session: Session | null
  recovery: boolean
  canRegister: boolean
}) {
  const [notice, setNotice] = useState('')
  const [factor, setFactor] = useState<{ id: string; secret?: string } | null>(null)
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [assurance, setAssurance] = useState('')
  useEffect(() => {
    if (!session) return
    let active = true
    void client()
      .auth.mfa.getAuthenticatorAssuranceLevel()
      .then(({ data }) => {
        if (active) setAssurance(data?.currentLevel ?? '')
      })
    return () => {
      active = false
    }
  }, [session])
  return (
    <Workflow>
      {(run, busy) => (
        <>
          {notice && <p role="status">{notice}</p>}
          {recovery && session ? (
            <form
              className="stack"
              onSubmit={(event) => {
                const form = payload(event)
                run(async () => {
                  const { error } = await client().auth.updateUser({ password: form.password })
                  if (error) throw error
                  setNotice('Password updated. Return to your workspace when ready.')
                })
              }}
            >
              <Field label="New password">
                <input name="password" type="password" autoComplete="new-password" required minLength={12} />
              </Field>
              <Button appearance="primary" type="submit" disabled={busy}>
                Save password
              </Button>
            </form>
          ) : session ? (
            <>
              <p>
                Signed in as {session.user.email} · {assurance || 'Checking session'}
              </p>
              {assurance === 'aal1' && !factor && (
                <Button
                  appearance="outline"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const listed = await client().auth.mfa.listFactors()
                      if (listed.error) throw listed.error
                      const existing = listed.data.totp[0]
                      if (existing) {
                        setFactor({ id: existing.id })
                        return
                      }
                      const enrolled = await client().auth.mfa.enroll({ factorType: 'totp' })
                      if (enrolled.error) throw enrolled.error
                      setFactor({ id: enrolled.data.id, secret: enrolled.data.totp.secret })
                    })
                  }
                >
                  Set up or verify MFA
                </Button>
              )}
              {factor && (
                <form
                  className="stack"
                  onSubmit={(event) => {
                    const form = payload(event)
                    run(async () => {
                      const { error } = await client().auth.mfa.challengeAndVerify({
                        factorId: factor.id,
                        code: form.code,
                      })
                      if (error) throw error
                      setFactor(null)
                      setAssurance('aal2')
                      setNotice('MFA verified.')
                    })
                  }}
                >
                  {factor.secret && (
                    <p>
                      Add this key to your authenticator app <code>{factor.secret}</code>
                    </p>
                  )}
                  <Field label="Authenticator code">
                    <input name="code" inputMode="numeric" pattern="[0-9]{6}" required />
                  </Field>
                  <Button appearance="primary" type="submit" disabled={busy}>
                    Verify MFA
                  </Button>
                </form>
              )}
              <div className="button-row">
                <ActionLink appearance="outline" to="/onboarding/workspace">
                  Choose an institution
                </ActionLink>
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { error } = await client().auth.signOut()
                      if (error) throw error
                      setAssurance('')
                      setFactor(null)
                      setNotice('')
                    })
                  }
                >
                  Sign out
                </Button>
              </div>
            </>
          ) : (
            <>
              <form
                className="stack"
                onSubmit={(event) => {
                  const form = payload(event)
                  run(async () => {
                    const auth = client().auth
                    const result =
                      mode === 'reset'
                        ? await auth.resetPasswordForEmail(form.email, { redirectTo: redirect() })
                        : mode === 'signup'
                          ? await auth.signUp({
                              email: form.email,
                              password: form.password,
                              options: { emailRedirectTo: redirect() },
                            })
                          : await auth.signInWithPassword({ email: form.email, password: form.password })
                    if (result.error) throw result.error
                    setNotice(
                      mode === 'reset'
                        ? 'If the address is registered, check your email for a reset link.'
                        : mode === 'signup'
                          ? 'Check your email to verify your account.'
                          : 'Signed in.',
                    )
                  })
                }}
              >
                <Field label="Email">
                  <input type="email" name="email" autoComplete="email" required />
                </Field>
                {mode !== 'reset' && (
                  <Field label="Password">
                    <input
                      type="password"
                      name="password"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      required
                      minLength={mode === 'signup' ? 12 : undefined}
                    />
                  </Field>
                )}
                <Button appearance="primary" type="submit" disabled={busy}>
                  {mode === 'signin'
                    ? 'Sign in'
                    : mode === 'signup'
                      ? 'Verify my email'
                      : 'Send password reset'}
                </Button>
              </form>
              <div className="button-row">
                {canRegister && mode !== 'signup' && (
                  <Button appearance="outline" onClick={() => setMode('signup')}>
                    Create verified account
                  </Button>
                )}
                {mode !== 'reset' && (
                  <Button appearance="ghost" onClick={() => setMode('reset')}>
                    Forgot password?
                  </Button>
                )}
                {mode !== 'signin' && (
                  <Button appearance="ghost" onClick={() => setMode('signin')}>
                    Back to sign in
                  </Button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Workflow>
  )
}

function Register() {
  const [values, setValues] = useState({
    name: '',
    institutionType: 'University',
    contactEmail: '',
    address: '',
    representativeName: '',
    website: '',
    evidence: '',
  })
  const [step, setStep] = useState(0)
  const [reference, setReference] = useState('')
  const requestId = useRef(crypto.randomUUID())
  const steps = ['Institution details', 'Representative', 'Verification', 'Review']
  const fill = (key: keyof typeof values, title: string, type = 'text', required = true) => (
    <Field label={title}>
      <input
        type={type}
        required={required}
        value={values[key]}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
      />
    </Field>
  )
  if (reference)
    return (
      <div className="stack">
        <p role="status">Application submitted. Save this private tracking reference.</p>
        <output className="full">{reference}</output>
        <ActionLink appearance="outline" to="/application-status">
          Open tracking
        </ActionLink>
      </div>
    )
  return (
    <Workflow>
      {(run, busy) => (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            if (step < steps.length - 1) {
              setStep(step + 1)
              return
            }
            run(async () => {
              const result = await onboardingRequest<{ trackingToken: string }>('apply', {
                ...values,
                requestId: requestId.current,
              })
              setReference(result.trackingToken)
            })
          }}
        >
          <StepProgress steps={steps} step={step} />
          {step === 0 && (
            <>
              {fill('name', 'Institution name')}
              {fill('contactEmail', 'Institution contact email', 'email')}
              {fill('address', 'Institution address')}
              {fill('website', 'Website', 'url', false)}
              <Field label="Institution type">
                <select
                  value={values.institutionType}
                  onChange={(e) => setValues({ ...values, institutionType: e.target.value })}
                >
                  {[
                    'University',
                    'Polytechnic',
                    'College',
                    'Primary school',
                    'Secondary school',
                    'Other institution',
                  ].map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {step === 1 && (
            <>
              {fill('representativeName', 'Authorized representative')}
              <p>The application uses the verified email from your current session.</p>
            </>
          )}
          {step === 2 && (
            <>
              {fill('evidence', 'Verification reference', 'text', false)}
              <p>
                Document upload is unavailable until malware scanning is configured.
              </p>
            </>
          )}
          {step === 3 && (
            <dl className="details">
              {Object.entries(values).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value || 'Not supplied'}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="button-row">
            <Button disabled={!step || busy} onClick={() => setStep(step - 1)}>
              Back
            </Button>
            <Button appearance="primary" type="submit" disabled={busy}>
              {step === 3 ? 'Submit application' : 'Continue'}
            </Button>
          </div>
        </form>
      )}
    </Workflow>
  )
}
function Track({ signedIn }: { signedIn: boolean }) {
  const [status, setStatus] = useState<string | null | undefined>()
  const [reference, setReference] = useState('')
  return (
    <Workflow>
      {(run, busy) => (
        <>
          <form
            className="stack"
            onSubmit={(event) => {
              const form = payload(event)
              run(async () => {
                const result = await onboardingRequest<{ status: string | null }>('track', {
                  token: form.token.trim(),
                })
                setReference(form.token.trim())
                setStatus(result.status)
              })
            }}
          >
            <Field label="Private tracking reference">
              <input name="token" required autoComplete="off" />
            </Field>
            <Button appearance="primary" type="submit" disabled={busy}>
              Check status
            </Button>
          </form>
          {status !== undefined && (
            <p role="status">{status?.replaceAll('_', ' ') ?? 'Application not found.'}</p>
          )}
          {signedIn && status === 'additional_information_requested' && (
            <form
              className="stack"
              onSubmit={(event) => {
                const form = payload(event)
                run(async () => {
                  const result = await onboardingRequest<{ status: string }>('respond', {
                    token: reference,
                    reason: form.reason,
                    requestId: crypto.randomUUID(),
                  })
                  setStatus(result.status)
                })
              }}
            >
              <Field label="Additional information">
                <textarea name="reason" required maxLength={2000} />
              </Field>
              <Button type="submit" disabled={busy}>
                Submit additional information
              </Button>
            </form>
          )}
        </>
      )}
    </Workflow>
  )
}
function Accept({ token }: { token: string }) {
  const [notice, setNotice] = useState('')
  return (
    <Workflow>
      {(run, busy) => (
        <form
          className="stack"
          onSubmit={(event) => {
            const form = payload(event)
            run(async () => {
              await onboardingRequest('accept', { token, admissionNumber: form.admissionNumber })
              setNotice('Membership accepted. Choose your institution. Administrators must verify MFA.')
            })
          }}
        >
          <Field label="Admission number (student invitations only)">
            <input name="admissionNumber" />
          </Field>
          <Button appearance="primary" type="submit" disabled={busy}>
            Accept membership
          </Button>
          {notice && <p role="status">{notice}</p>}
        </form>
      )}
    </Workflow>
  )
}
export function ReviewQueue({ send = onboardingRequest }: { send?: typeof onboardingRequest }) {
  const [apps, setApps] = useState<Application[] | null>(null)
  const [docs, setDocs] = useState<Record<string, VerificationDocument[]>>({})
  const [download, setDownload] = useState('')
  const load = async () => setApps(await send<Application[]>('review_queue'))
  return (
    <Workflow>
      {(run, busy) => (
        <>
          <Button appearance="outline" disabled={busy} onClick={() => run(load)}>
            Load applications
          </Button>
          {import.meta.env.DEV && download && (
            <a href={download} target="_blank" rel="noreferrer" className="inline-link">
              Open authorized document (expires in 60 seconds)
            </a>
          )}
          {apps?.length === 0 && <p>No institution applications found.</p>}
          {apps?.map((app) => (
            <Panel key={app.id} title={app.institution_name}>
              <div className="stack">
                <p>
                  {app.status.replaceAll('_', ' ')} · {app.representative_email}
                </p>
                <p>{app.address}</p>
                {app.evidence && <p>{app.evidence}</p>}
                <p>New document intake is disabled until malware scanning is configured.</p>
                {import.meta.env.DEV && <><Button
                  appearance="outline"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { data, error } = await client().rpc('review_verification_documents', {
                        application: app.id,
                      })
                      if (error) throw error
                      setDocs((previous) => ({ ...previous, [app.id]: data }))
                    })
                  }
                >
                  Load verification documents
                </Button>
                {docs[app.id]?.length === 0 && <p>No documents on this application.</p>}
                {docs[app.id]?.map((doc) => (
                  <div className="button-row" key={doc.id}>
                    <span>
                      {doc.mimeType} · {doc.bytes} bytes · {doc.status}
                    </span>
                    {doc.status === 'clean' && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const { data, error } = await client().functions.invoke('verification-download', {
                              body: { application: app.id, document: doc.id },
                            })
                            if (error) throw error
                            setDownload(data.url)
                          })
                        }
                      >
                        Request download
                      </Button>
                    )}
                  </div>
                ))}
                </>}
                <ul>
                  {app.reviews.map((item) => (
                    <li key={item.id}>
                      {item.action.replaceAll('_', ' ')} {item.reason}
                    </li>
                  ))}
                </ul>
                {!['approved', 'rejected'].includes(app.status) && (
                  <form
                    className="stack"
                    onSubmit={(event) => {
                      const form = payload(event)
                      run(async () => {
                        await send('review', {
                          applicationId: app.id,
                          requestId: crypto.randomUUID(),
                          ...form,
                        })
                        await load()
                      })
                    }}
                  >
                    <Field label="Decision">
                      <select name="action">
                        <option value="under_review">Under review</option>
                        <option value="additional_information_requested">
                          Request additional information
                        </option>
                        <option value="approved">Approve</option>
                        <option value="rejected">Reject</option>
                      </select>
                    </Field>
                    <Field label="Decision reason">
                      <textarea name="reason" maxLength={2000} />
                    </Field>
                    <Button appearance="primary" type="submit" disabled={busy}>
                      Record decision
                    </Button>
                  </form>
                )}
              </div>
            </Panel>
          ))}
        </>
      )}
    </Workflow>
  )
}

function Workspace({ session }: { session: Session }) {
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [current, setCurrent] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const [workspaceLoading, setWorkspaceLoading] = useState(true)
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const { data, error } = await client().from('institutions').select('id,code,name').order('name')
        if (!active) return
        if (error) throw error
        setTenants(data)
        if (data.length === 1) setCurrent(data[0].id)
      } catch {
        if (active) setWorkspaceError('Could not load your institutions. Refresh this page to try again.')
      } finally {
        if (active) setWorkspaceLoading(false)
      }
    })()
    return () => { active = false }
  }, [])
  const [manage, setManage] = useState(false)
  const [rows, setRows] = useState<StudentInput[]>([])
  const [batch, setBatch] = useState<Batch | null>(null)
  const [inviteRows, setInviteRows] = useState<Invitation[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [roster, setRoster] = useState<RosterEntry[]>([])
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [notice, setNotice] = useState('')
  const request = useRef(crypto.randomUUID())
  const loadInvites = async (institutionId: string) =>
    setInviteRows(await onboardingRequest<Invitation[]>('invitations', { institutionId }))
  const loadRoster = async (institutionId: string) => {
    const { data, error } = await client()
      .from('student_records')
      .select('id,display_name,admission_number,record_status,membership_id')
      .eq('institution_id', institutionId)
      .order('display_name')
      .limit(100)
    if (error) throw error
    setRoster(data)
  }
  const unitsField = (
    <Field label="Organizational unit">
      <select name="unitId">
        <option value="">Unassigned</option>
        {units.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.name}
          </option>
        ))}
      </select>
    </Field>
  )
  return (
    <Workflow>
      {(run, busy) => (
        <>
          <ComplaintNotifications key={session.user.id} />
          {workspaceLoading && <p role="status">Loading your institutions…</p>}
          {workspaceError && <p role="alert">{workspaceError}</p>}
          {!workspaceLoading && !workspaceError && tenants.length === 0 && (
            <p>You have no active institution memberships. Use your invitation to join an institution.</p>
          )}
          <Field label="Institution workspace">
            <select
              value={current}
              disabled={busy}
              onChange={(event) => {
                setCurrent(event.target.value)
                setManage(false)
                setRows([])
                setBatch(null)
                setInviteRows([])
                setMembers([])
                setRoster([])
                setUnits([])
                setNotice('')
              }}
            >
              <option value="">Choose an institution</option>
              {tenants.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </select>
          </Field>
          {current && (
            <Panel title="Complaint workspaces">
              <div className="button-row">
                <ActionLink
                  appearance="outline"
                  to={'/portal/student/complaints?institution=' + encodeURIComponent(current)}
                >
                  Student complaints
                </ActionLink>
                <ActionLink
                  appearance="outline"
                  to={'/portal/officer/complaints?institution=' + encodeURIComponent(current)}
                >
                  Officer complaints
                </ActionLink>
                <ActionLink
                  appearance="outline"
                  to={'/portal/institution-admin/complaints?institution=' + encodeURIComponent(current)}
                >
                  Institution complaint management
                </ActionLink>
                <ActionLink appearance="outline" to={'/portal/institution-admin/reports?institution=' + encodeURIComponent(current)}>
                  Reports and analytics
                </ActionLink>
                <ActionLink appearance="outline" to={'/portal/institution-admin/settings?institution=' + encodeURIComponent(current)}>
                  Institution settings
                </ActionLink>
              </div>
            </Panel>
          )}
          {current && (
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const institutionId = current
                  await loadInvites(institutionId)
                  const [people, orgUnits] = await Promise.all([
                    client()
                      .from('institution_memberships')
                      .select('id,institution_id,user_id,organization_unit_id')
                      .eq('institution_id', institutionId)
                      .eq('status', 'active'),
                    client()
                      .from('organization_units')
                      .select('id,name')
                      .eq('institution_id', institutionId)
                      .eq('active', true),
                  ])
                  if (people.error) throw people.error
                  if (orgUnits.error) throw orgUnits.error
                  setUnits(orgUnits.data)
                  setMembers(people.data)
                  await loadRoster(institutionId)
                  setManage(true)
                })
              }
            >
              Open onboarding administration
            </Button>
          )}
          {notice && <p role="status">{notice}</p>}
          {manage && current && (
            <>
              <Panel title="Student registration">
                <form
                  className="stack"
                  onSubmit={(event) => {
                    const form = payload(event)
                    run(async () => {
                      const single = [
                        {
                          name: form.name,
                          email: form.email,
                          admissionNumber: form.admissionNumber,
                          unitId: form.unitId,
                        },
                      ]
                      const result = await onboardingRequest<Batch>('student_import', {
                        institutionId: current,
                        rows: single,
                        requestId: crypto.randomUUID(),
                      })
                      setBatch(result)
                      if (result.created) await Promise.all([loadInvites(current), loadRoster(current)])
                    })
                  }}
                >
                  <Field label="Full name">
                    <input name="name" required />
                  </Field>
                  <Field label="Email">
                    <input name="email" type="email" required />
                  </Field>
                  <Field label="Admission number">
                    <input name="admissionNumber" required />
                  </Field>
                  {unitsField}
                  <Button appearance="primary" type="submit" disabled={busy}>
                    Register and invite student
                  </Button>
                </form>
              </Panel>
              <Panel title="CSV student import">
                <div className="stack">
                  <p>
                    Use the headers Name, Email, Admission Number, and optional Unit ID. Maximum 100 rows.
                  </p>
                  <Field label="Student CSV">
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        setRows([])
                        setBatch(null)
                        if (file)
                          run(async () => {
                            if (file.size > 100000) throw new Error('Maximum CSV size is 100 KB.')
                            setRows(parseStudentCsv(await file.text()))
                            request.current = crypto.randomUUID()
                          })
                      }}
                    />
                  </Field>
                  {rows.length > 0 && (
                    <ul>
                      {rows.slice(0, 10).map((row, index) => (
                        <li key={index}>
                          {row.admissionNumber} · {row.name} · {row.email}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="button-row">
                    <Button
                      disabled={busy || !rows.length}
                      onClick={() =>
                        run(async () =>
                          setBatch(
                            await onboardingRequest<Batch>('student_preview', {
                              institutionId: current,
                              rows,
                            }),
                          ),
                        )
                      }
                    >
                      Validate preview
                    </Button>
                    <Button
                      appearance="primary"
                      disabled={busy || !rows.length || !batch || batch.errors.length > 0}
                      onClick={() =>
                        run(async () => {
                          setBatch(
                            await onboardingRequest<Batch>('student_import', {
                              institutionId: current,
                              rows,
                              requestId: request.current,
                            }),
                          )
                          await loadInvites(current)
                        })
                      }
                    >
                      Import and invite
                    </Button>
                  </div>
                </div>
              </Panel>
              {batch && (
                <div role="status">
                  <p>
                    {batch.total} rows · {batch.created} created
                  </p>
                  <ul>
                    {batch.errors.map((error) => (
                      <li key={error.row}>
                        Row {error.row}: {error.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <Panel title="Staff invitation">
                <form
                  className="stack"
                  onSubmit={(event) => {
                    const form = payload(event)
                    run(async () => {
                      await onboardingRequest('staff_invite', { institutionId: current, ...form })
                      await loadInvites(current)
                      setNotice('Invitation queued.')
                    })
                  }}
                >
                  <Field label="Staff name">
                    <input name="name" required />
                  </Field>
                  <Field label="Staff email">
                    <input type="email" name="email" required />
                  </Field>
                  <Field label="Staff role">
                    <select name="role">
                      <option value="officer">Officer</option>
                      <option value="institution-admin">Institution Admin</option>
                    </select>
                  </Field>
                  {unitsField}
                  <Button appearance="primary" type="submit" disabled={busy}>
                    Queue staff invitation
                  </Button>
                </form>
              </Panel>
              <Panel title="Student roster">
                <div className="stack">
                  <Button appearance="outline" disabled={busy} onClick={() => run(() => loadRoster(current))}>
                    Refresh roster
                  </Button>
                  {roster.length === 0 && <p>No student records found.</p>}
                  {roster.map((student) => (
                    <div key={student.id}>
                      <strong>{student.display_name}</strong>
                      <p>
                        {student.admission_number} · {student.record_status} ·{' '}
                        {student.membership_id ? 'Activated' : 'Awaiting activation'}
                      </p>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel title="Invitation status">
                <div className="stack">
                  {inviteRows.map((invite) => (
                    <div className="row" key={invite.id}>
                      <span>
                        {invite.recipient} ·{' '}
                        {invite.accepted_at ? 'Accepted' : invite.revoked_at ? 'Revoked' : 'Pending'}
                      </span>
                      {!invite.accepted_at && !invite.revoked_at && (
                        <div className="button-row">
                          {['resend', 'revoke'].map((action) => (
                            <Button
                              key={action}
                              disabled={busy}
                              onClick={() =>
                                run(async () => {
                                  await onboardingRequest(action, {
                                    institutionId: current,
                                    invitationId: invite.id,
                                  })
                                  await loadInvites(current)
                                })
                              }
                            >
                              {action === 'resend' ? 'Resend' : 'Revoke'}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel title="Active memberships">
                <div className="stack">
                  {members
                    .filter((member) => member.user_id !== session.user.id)
                    .map((member) => (
                      <div key={member.id} className="button-row">
                        <span>
                          {inviteRows.find((invite) => invite.accepted_by === member.user_id)?.recipient ??
                            member.id}
                        </span>
                        <Button
                          appearance="destructive"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await onboardingRequest('suspend_membership', {
                                institutionId: current,
                                membershipId: member.id,
                              })
                              setMembers(members.filter((item) => item.id !== member.id))
                              setNotice('Membership suspended.')
                            })
                          }
                        >
                          Suspend membership
                        </Button>
                      </div>
                    ))}
                </div>
              </Panel>
            </>
          )}
        </>
      )}
    </Workflow>
  )
}

export default function LocalOnboarding({ stage, invitation = '' }: { stage: Stage; invitation?: string }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)
  useEffect(() => {
    if (!localClient) return
    const listener = client().auth.onAuthStateChange((event, value) => {
      setSession(value)
      setLoading(false)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })
    return () => listener.data.subscription.unsubscribe()
  }, [])
  if (!localClient)
    return (
      <PublicFrame>
        <p role="alert">Onboarding is currently unavailable.</p>
      </PublicFrame>
    )
  return (
    <PublicFrame>
      <div className="public-shell public-section narrow">
        <Heading
          title={titles[stage]}
          description="Use your verified email to access SmartResolve."
        />
        {loading ? (
          <p role="status">Checking session…</p>
        ) : (
          <>
            <Panel>
              <AuthForm session={session} recovery={recovery} canRegister={stage !== 'review'} />
            </Panel>
            <Panel>
              {stage === 'track' ? (
                <Track signedIn={!!session} />
              ) : !session ? (
                <p>Verify your email and sign in to use onboarding.</p>
              ) : stage === 'register' ? (
                <Register />
              ) : stage === 'accept' ? (
                <Accept token={invitation} />
              ) : stage === 'review' ? (
                <><PlatformManagement key={session.user.id} /><ReviewQueue /></>
              ) : stage === 'workspace' ? (
                <Workspace key={session.user.id} session={session} />
              ) : (
                <div className="button-row">
                  <Link to="/register">Register your institution</Link>
                  <Link to="/onboarding/workspace">Choose workspace</Link>
                </div>
              )}
            </Panel>
          </>
        )}
      </div>
    </PublicFrame>
  )
}
