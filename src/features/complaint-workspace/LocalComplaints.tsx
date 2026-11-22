import type { Session } from '@supabase/supabase-js'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ActionLink, Badge, Button, Field, Heading, Panel } from '../../components/ui'
import { StepProgress } from '../Complaints'
import { PublicFrame } from '../Public'
import { ComplaintDeadline, ComplaintNotifications, SLAManagement } from './CaseServices'
import { localClient } from '../onboarding/client'

export type ComplaintRole = 'student' | 'officer' | 'institution-admin'
type Option = { id: string; name: string }
type Options = {
  canSubmit: boolean
  canManage: boolean
  canWork: boolean
  canReveal: boolean
  reopeningDays: number
  categories: Option[]
  units: Option[]
  officers: Option[]
}
type Summary = {
  id: string
  title: string
  tracking_reference: string
  status: string
  category_id: string
  organization_unit_id: string
  effective_priority: string | null
  updated_at: string
}
type Case = Summary & {
  description: string
  confidential: boolean
  suggested_priority: string
  version: number
  resolution_cycle: number
}
type CaseDetail = {
  complaint: Case
  identifiedStudent: string | null
  viewer: { owner: boolean; officer: boolean; admin: boolean }
  timeline: { id: string; action: string; to_status: string; created_at: string }[]
  messages: { id: string; body: string; author_role: string }[]
  notes: { id: string; body: string }[]
  assignments: {
    id: string
    officer: string
    assigned_at: string
    ended_at: string | null
    reason: string | null
  }[]
  resolutions: { id: string; cycle: number; summary: string; status: string; review_reason: string | null }[]
  feedback: { id: string; cycle: number; rating: number; comment: string | null }[]
  reopening: { id: string; cycle: number; status: string; reason: string; decision_reason: string | null }[]
}
const statuses = [
  'submitted',
  'under_review',
  'assigned',
  'in_progress',
  'resolution_submitted',
  'closed',
  'reopened',
]
const priorities = ['low', 'normal', 'high', 'urgent']
const labels: Record<string, string> = {
  review_complaint: 'Under review',
  confirm_complaint_priority: 'Priority confirmed',
  assign_complaint: 'Assignment updated',
  start_complaint_work: 'Work started',
  add_progress: 'Progress updated',
  submit_resolution: 'Resolution proposed',
  approve_complaint_closure: 'Closure approved',
  reject_complaint_resolution: 'Resolution returned',
  request_complaint_reopening: 'Reopening requested',
  decide_complaint_reopening: 'Reopening decision recorded',
  add_complaint_message: 'Message sent',
  submit_feedback: 'Feedback submitted',
  submit_complaint: 'Complaint submitted',
}
const readable = (value: string) => value.replaceAll('_', ' ')
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Request failed.')
async function rpc<T>(operation: string, data: Record<string, unknown>): Promise<T> {
  if (!localClient) throw new Error('Local complaint access is unavailable.')
  const response = await localClient.rpc('complaint_request', { operation, data })
  if (response.error) throw new Error(response.error.message)
  return response.data as T
}
function formValues(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
}
function Choices({ options, empty = 'Select an option' }: { options: Option[]; empty?: string }) {
  return (
    <>
      <option value="">{empty}</option>
      {options.map((option) => (
        <option value={option.id} key={option.id}>
          {option.name}
        </option>
      ))}
    </>
  )
}
type Run = (work: () => Promise<void>) => void
function Task({ children }: { children: (run: Run, busy: boolean) => ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run: Run = async (work) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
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
const pathFor = (role: ComplaintRole, institutionId: string, caseId = '') =>
  '/portal/' +
  role +
  '/complaints' +
  (caseId ? '/' + caseId : '') +
  '?institution=' +
  encodeURIComponent(institutionId)

function Submit({ institutionId, options }: { institutionId: string; options: Options }) {
  const [draft, setDraft] = useState({
    categoryId: '',
    unitId: '',
    title: '',
    description: '',
    priority: 'normal',
    confidential: false,
  })
  const [step, setStep] = useState(0)
  const [requestId] = useState(() => crypto.randomUUID())
  const navigate = useNavigate()
  const steps = ['Category and unit', 'Complaint details', 'Review and submit']
  const change = (key: keyof typeof draft, value: string | boolean) =>
    setDraft((current) => ({ ...current, [key]: value }))
  return (
    <Task>
      {(run, busy) => (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            if (step < 2) {
              setStep(step + 1)
              return
            }
            run(async () => {
              const submitted = await rpc<{ id: string; trackingReference: string }>('submit_complaint', {
                institutionId,
                requestId,
                ...draft,
              })
              navigate(pathFor('student', institutionId, submitted.id))
            })
          }}
        >
          <StepProgress steps={steps} step={step} />
          {step === 0 && (
            <>
              <Field label="Category">
                <select
                  required
                  value={draft.categoryId}
                  onChange={(event) => change('categoryId', event.target.value)}
                >
                  <Choices options={options.categories} />
                </select>
              </Field>
              <Field label="Organizational unit">
                <select
                  required
                  value={draft.unitId}
                  onChange={(event) => change('unitId', event.target.value)}
                >
                  <Choices options={options.units} />
                </select>
              </Field>
              {!options.units.length && (
                <p>Ask your institution to add an active organizational unit before submitting.</p>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <Field label="Complaint title">
                <input
                  required
                  maxLength={150}
                  value={draft.title}
                  onChange={(event) => change('title', event.target.value)}
                />
              </Field>
              <Field label="What happened?">
                <textarea
                  required
                  maxLength={5000}
                  value={draft.description}
                  onChange={(event) => change('description', event.target.value)}
                />
              </Field>
              <Field label="Suggested priority">
                <select value={draft.priority} onChange={(event) => change('priority', event.target.value)}>
                  {priorities.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Field>
              <label>
                <input
                  type="checkbox"
                  checked={draft.confidential}
                  onChange={(event) => change('confidential', event.target.checked)}
                />{' '}
                Submit confidentially
              </label>
              <p>
                Names or identifying details in descriptions, messages or files may reveal your identity.
              </p>
            </>
          )}
          {step === 2 && (
            <>
              <dl className="details">
                <div>
                  <dt>Title</dt>
                  <dd>{draft.title}</dd>
                </div>
                <div>
                  <dt>Description</dt>
                  <dd>{draft.description}</dd>
                </div>
                <div>
                  <dt>Category and unit</dt>
                  <dd>
                    {options.categories.find((c) => c.id === draft.categoryId)?.name} ·{' '}
                    {options.units.find((u) => u.id === draft.unitId)?.name}
                  </dd>
                </div>
                <div>
                  <dt>Privacy and suggested priority</dt>
                  <dd>
                    {draft.confidential ? 'Confidential' : 'Identified'} · {draft.priority}
                  </dd>
                </div>
              </dl>
              <p>Attachments are unavailable in this milestone.</p>
            </>
          )}
          <div className="button-row">
            <Button disabled={step === 0 || busy} onClick={() => setStep(step - 1)}>
              Back
            </Button>
            <Button appearance="primary" type="submit" disabled={busy}>
              {step === 2 ? 'Submit complaint' : 'Continue'}
            </Button>
          </div>
        </form>
      )}
    </Task>
  )
}

function Queue({
  role,
  institutionId,
  options,
}: {
  role: ComplaintRole
  institutionId: string
  options: Options
}) {
  const [rows, setRows] = useState<Summary[]>([])
  const [filters, setFilters] = useState({ status: '', categoryId: '', unitId: '', priority: '' })
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reopeningDays, setReopeningDays] = useState(options.reopeningDays)
  useEffect(() => {
    let active = true
    setLoading(true)
    void rpc<Summary[]>('list', { institutionId, workspace: role, ...filters, offset }).then(
      (result) => {
        if (active) {
          setRows(result)
          setError('')
          setLoading(false)
        }
      },
      (failure) => {
        if (active) {
          setError(errorMessage(failure))
          setLoading(false)
        }
      },
    )
    return () => {
      active = false
    }
  }, [institutionId, filters, offset, role])
  const filter = (key: keyof typeof filters, value: string) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setOffset(0)
  }
  return (
    <div className="stack">
      <ComplaintNotifications />
      {role === 'institution-admin' && <SLAManagement key={institutionId} institutionId={institutionId} categories={options.categories} />}
      {role === 'student' && (
        <ActionLink
          appearance="primary"
          to={'/portal/student/submit?institution=' + encodeURIComponent(institutionId)}
        >
          Submit complaint
        </ActionLink>
      )}
      <Panel
        title={
          role === 'student'
            ? 'Complaint history'
            : role === 'officer'
              ? 'Assigned complaints'
              : 'Institution complaints'
        }
      >
        <div className="toolbar">
          <Field label="Status">
            <select value={filters.status} onChange={(e) => filter('status', e.target.value)}>
              <option value="">All statuses</option>
              {statuses.map((s) => (
                <option value={s} key={s}>
                  {readable(s)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select value={filters.categoryId} onChange={(e) => filter('categoryId', e.target.value)}>
              <Choices options={options.categories} empty="All categories" />
            </select>
          </Field>
          <Field label="Unit">
            <select value={filters.unitId} onChange={(e) => filter('unitId', e.target.value)}>
              <Choices options={options.units} empty="All units" />
            </select>
          </Field>
          <Field label="Effective priority">
            <select value={filters.priority} onChange={(e) => filter('priority', e.target.value)}>
              <option value="">All priorities</option>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
        </div>
        <div role="status">
          {loading ? 'Loading complaints…' : error || (!rows.length ? 'No complaints found.' : '')}
        </div>
        <div className="row-list">
          {!loading &&
            !error &&
            rows.map((row) => (
              <ActionLink key={row.id} appearance="ghost" to={pathFor(role, institutionId, row.id)}>
                {row.title} · {row.tracking_reference} · {readable(row.status)}
              </ActionLink>
            ))}
        </div>
        <div className="button-row">
          <Button disabled={loading || offset === 0} onClick={() => setOffset(offset - 50)}>
            Previous page
          </Button>
          <Button disabled={loading || rows.length < 50} onClick={() => setOffset(offset + 50)}>
            Next page
          </Button>
        </div>
      </Panel>
      {role === 'institution-admin' && !options.units.length && (
        <Panel title="Set up a reporting unit">
          <Task>
            {(run, busy) => (
              <form
                className="stack"
                onSubmit={(event) => {
                  const fields = formValues(event)
                  run(async () => {
                    if (!localClient) throw new Error('Local complaint access is unavailable.')
                    const { error } = await localClient.from('organization_units').insert({
                      institution_id: institutionId,
                      name: fields.name,
                      unit_type: fields.unitType,
                    })
                    if (error) throw new Error(error.message)
                    location.reload()
                  })
                }}
              >
                <Field label="Unit name">
                  <input name="name" required maxLength={160} />
                </Field>
                <Field label="Unit type">
                  <input name="unitType" required maxLength={60} placeholder="Department" />
                </Field>
                <Button appearance="primary" type="submit" disabled={busy}>
                  Add reporting unit
                </Button>
              </form>
            )}
          </Task>
        </Panel>
      )}
      {role === 'institution-admin' && (
        <Panel title="Reopening policy">
          <Task>
            {(run, busy) => (
              <form
                className="stack"
                onSubmit={(event) => {
                  const values = formValues(event)
                  run(async () => {
                    const result = await rpc<{ reopeningDays: number }>('reopening_window', {
                      institutionId,
                      days: Number(values.days),
                    })
                    setReopeningDays(result.reopeningDays)
                  })
                }}
              >
                <Field label="Reopening window in days (0 disables)">
                  <input name="days" type="number" min={0} max={365} required defaultValue={reopeningDays} />
                </Field>
                <Button appearance="primary" type="submit" disabled={busy}>
                  Save reopening window
                </Button>
                <p role="status">Current window: {reopeningDays} days.</p>
              </form>
            )}
          </Task>
        </Panel>
      )}
    </div>
  )
}
function CaseAction({
  title,
  onAction,
  run,
  busy,
  children,
}: {
  title: string
  onAction: (values: Record<string, string>) => Promise<void>
  run: Run
  busy: boolean
  children?: ReactNode
}) {
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        const values = formValues(event)
        run(() => onAction(values))
      }}
    >
      {children}
      <Button type="submit" appearance="outline" disabled={busy}>
        {title}
      </Button>
    </form>
  )
}
const textField = (label: string, name: string, limit = 2000, required = true) => (
  <Field label={label}>
    <textarea name={name} maxLength={limit} required={required} />
  </Field>
)

function CaseView({
  role,
  institutionId,
  complaintId,
  options,
}: {
  role: ComplaintRole
  institutionId: string
  complaintId: string
  options: Options
}) {
  const [detail, setDetail] = useState<CaseDetail | null>(null)
  const [error, setError] = useState('')
  const [revealed, setRevealed] = useState<{ displayName: string; admissionNumber: string } | null>(null)
  useEffect(() => {
    let active = true
    void rpc<CaseDetail>('detail', { institutionId, complaintId, workspace: role }).then(
      (result) => {
        if (active) setDetail(result)
      },
      (failure) => {
        if (active) setError(errorMessage(failure))
      },
    )
    return () => {
      active = false
    }
  }, [institutionId, complaintId, role])
  if (!detail) return <p role={error ? 'alert' : 'status'}>{error || 'Loading complaint…'}</p>
  const c = detail.complaint
  const open = c.status !== 'closed'
  const admin = role === 'institution-admin' && detail.viewer.admin
  const officer = role === 'officer' && detail.viewer.officer
  const student = role === 'student' && detail.viewer.owner
  const currentAssignment = detail.assignments.some((entry) => !entry.ended_at)
  const canRequest = student && !open && !detail.reopening.some((request) => request.status === 'pending')
  const execute = async (operation: string, values: Record<string, unknown> = {}) => {
    await rpc(operation, { institutionId, complaintId, version: c.version, ...values })
    setDetail(await rpc<CaseDetail>('detail', { institutionId, complaintId, workspace: role }))
  }
  return (
    <div className="stack">
      <ActionLink appearance="outline" to={pathFor(role, institutionId)}>
        Back to complaints
      </ActionLink>
      <Panel title={c.title}>
        <div className="stack">
          <p>
            Tracking reference <strong>{c.tracking_reference}</strong>
          </p>
          <Badge>{readable(c.status)}</Badge>
          <p>{c.description}</p>
          <p>
            Suggested priority: {c.suggested_priority} · Effective priority:{' '}
            {c.effective_priority ?? 'Awaiting confirmation'}
          </p>
          <p>
            {c.confidential
              ? 'Confidential complaint'
              : detail.identifiedStudent
                ? 'Submitted by ' + detail.identifiedStudent
                : 'Identified complaint'}
          </p>
        </div>
      </Panel>
      <ComplaintDeadline institutionId={institutionId} complaintId={complaintId} revision={c.version} closed={!open} />
      <div className="content-grid">
        <Panel title="Timeline">
          <ol className="timeline">
            {detail.timeline.map((event) => (
              <li key={event.id}>
                <strong>{labels[event.action] ?? readable(event.action)}</strong>
                <p>
                  {readable(event.to_status)} · {new Date(event.created_at).toLocaleString()}
                </p>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="Resolutions and reopening">
          <div className="stack">
            {detail.resolutions.length === 0 && <p>No resolution visible yet.</p>}
            {detail.resolutions.map((resolution) => (
              <div key={resolution.id}>
                <strong>
                  Cycle {resolution.cycle} · {resolution.status}
                </strong>
                <p>{resolution.summary}</p>
                {resolution.review_reason && <p>{resolution.review_reason}</p>}
              </div>
            ))}
            {detail.reopening.map((entry) => (
              <div key={entry.id}>
                <strong>Reopening · {entry.status}</strong>
                <p>{entry.reason}</p>
                {entry.decision_reason && <p>{entry.decision_reason}</p>}
              </div>
            ))}
            {detail.feedback.map((entry) => (
              <div key={entry.id}>
                <strong>
                  Cycle {entry.cycle} feedback · {entry.rating}/5
                </strong>
                {entry.comment && <p>{entry.comment}</p>}
              </div>
            ))}
          </div>
        </Panel>
      </div>
      {(admin || officer) && (
        <Panel title="Assignment history">
          <div className="stack">
            {detail.assignments.map((entry) => (
              <p key={entry.id}>
                {entry.officer} · {entry.ended_at ? 'Ended' : 'Current'} ·{' '}
                {new Date(entry.assigned_at).toLocaleString()}
                {entry.reason ? ' · ' + entry.reason : ''}
              </p>
            ))}
            {!detail.assignments.length && <p>Unassigned.</p>}
          </div>
        </Panel>
      )}
      <Panel title="Messages and actions">
        <Task>
          {(run, busy) => {
            const action = (
              operation: string,
              title: string,
              fields?: ReactNode,
              convert?: (v: Record<string, string>) => Record<string, unknown>,
            ) => (
              <CaseAction
                key={operation}
                title={title}
                run={run}
                busy={busy}
                onAction={(values) => execute(operation, convert ? convert(values) : values)}
              >
                {fields}
              </CaseAction>
            )
            return (
              <>
                <div className="stack">
                  {detail.messages.map((line) => (
                    <div key={line.id}>
                      <strong>{readable(line.author_role)}</strong>
                      <p>{line.body}</p>
                    </div>
                  ))}
                </div>
                {open && action('add_complaint_message', 'Send message', textField('Message', 'body', 3000))}
                {(officer || admin) && (
                  <div className="stack">
                    <h3>Internal notes</h3>
                    {detail.notes.map((note) => (
                      <p key={note.id}>{note.body}</p>
                    ))}
                    {open &&
                      action(
                        'add_internal_note',
                        'Save internal note',
                        textField('Internal note', 'body', 3000),
                      )}
                  </div>
                )}
                {officer && c.status === 'assigned' && action('start_complaint_work', 'Begin work')}
                {officer && c.status === 'in_progress' && (
                  <>
                    {action(
                      'add_progress',
                      'Post progress update',
                      textField('Progress update', 'body', 3000),
                    )}
                    {action(
                      'submit_resolution',
                      'Submit proposed resolution',
                      textField('Resolution summary', 'body', 5000),
                    )}
                  </>
                )}
                {admin && c.status === 'submitted' && action('review_complaint', 'Mark under review')}
                {admin &&
                  open &&
                  action(
                    'confirm_complaint_priority',
                    'Confirm effective priority',
                    <Field label="Effective priority">
                      <select name="priority" defaultValue={c.effective_priority ?? c.suggested_priority}>
                        {priorities.map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                    </Field>,
                  )}
                {admin &&
                  ['submitted', 'under_review', 'assigned', 'in_progress', 'reopened'].includes(c.status) &&
                  action(
                    'assign_complaint',
                    currentAssignment ? 'Reassign officer' : 'Assign officer',
                    <>
                      <Field label="Eligible officer">
                        <select name="officerId" required>
                          <Choices options={options.officers} />
                        </select>
                      </Field>
                      {currentAssignment && textField('Reassignment reason', 'reason', 1000)}
                    </>,
                  )}
                {admin && c.status === 'resolution_submitted' && (
                  <>
                    {action('approve_complaint_closure', 'Approve final closure')}
                    {action(
                      'reject_complaint_resolution',
                      'Return resolution for further work',
                      textField('Review reason', 'reason'),
                    )}
                  </>
                )}
                {student &&
                  !open &&
                  !detail.feedback.some((f) => f.cycle === c.resolution_cycle) &&
                  action(
                    'submit_feedback',
                    'Submit feedback',
                    <>
                      <Field label="Satisfaction rating">
                        <select name="rating">
                          {[5, 4, 3, 2, 1].map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      </Field>
                      {textField('Optional feedback comment', 'comment', 2000, false)}
                    </>,
                    (values) => ({ ...values, rating: Number(values.rating) }),
                  )}
                {canRequest &&
                  action(
                    'request_complaint_reopening',
                    'Request reopening',
                    textField('Reopening reason', 'reason'),
                  )}
                {admin &&
                  !open &&
                  detail.reopening.some((request) => request.status === 'pending') &&
                  action(
                    'decide_complaint_reopening',
                    'Record reopening decision',
                    <>
                      <Field label="Reopening decision">
                        <select name="approved">
                          <option value="true">Approve reopening</option>
                          <option value="false">Reject reopening</option>
                        </select>
                      </Field>
                      {textField('Decision reason', 'reason')}
                    </>,
                    (values) => ({ ...values, approved: values.approved === 'true' }),
                  )}
                {admin && options.canReveal && c.confidential && (
                  <CaseAction
                    title="Reveal confidential identity"
                    run={run}
                    busy={busy}
                    onAction={async (values) => {
                      setRevealed(null)
                      setRevealed(
                        await rpc('reveal_confidential_identity', {
                          institutionId,
                          complaintId,
                          reason: values.reason,
                        }),
                      )
                    }}
                  >
                    {textField('Identity reveal reason', 'reason', 1000)}
                    <p>This action requires MFA and is recorded in the audit history.</p>
                  </CaseAction>
                )}
                {revealed && (
                  <div role="status">
                    <p>
                      {revealed.displayName} · {revealed.admissionNumber}
                    </p>
                    <Button onClick={() => setRevealed(null)}>Clear revealed identity</Button>
                  </div>
                )}
              </>
            )
          }}
        </Task>
      </Panel>
    </div>
  )
}

export default function LocalComplaints({
  role,
  complaintId,
  submit,
}: {
  role: ComplaintRole
  complaintId?: string
  submit?: boolean
}) {
  const [params] = useSearchParams()
  const institutionId = params.get('institution') ?? ''
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [options, setOptions] = useState<Options | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!localClient) return
    const { data } = localClient.auth.onAuthStateChange((_event, value) => {
      setSession(value)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    let active = true
    if (session && institutionId)
      void rpc<Options>('options', { institutionId }).then(
        (result) => {
          if (active) {
            setOptions(result)
            setError('')
          }
        },
        (failure) => {
          if (active) {
            setOptions(null)
            setError(errorMessage(failure))
          }
        },
      )
    return () => {
      active = false
    }
  }, [session, institutionId])
  const allowed =
    !!options &&
    (role === 'student' ? options.canSubmit : role === 'officer' ? options.canWork : options.canManage)
  const title = submit
    ? 'Submit a complaint'
    : role === 'student'
      ? 'My complaints'
      : role === 'officer'
        ? 'Officer complaint workspace'
        : 'Institution complaint management'
  return (
    <PublicFrame>
      <div className="public-shell public-section narrow">
        <Heading title={title} description="Local complaint workspace. Use synthetic information only." />
        <div className="stack">
          <ActionLink appearance="outline" to="/onboarding/workspace">
            Change institution or role
          </ActionLink>
          {!localClient ? (
            <p role="alert">Local complaint services require a loopback endpoint and a publishable key.</p>
          ) : loading ? (
            <p role="status">Checking session…</p>
          ) : !session ? (
            <ActionLink appearance="primary" to={'/login/' + role}>
              Sign in
            </ActionLink>
          ) : !institutionId ? (
            <p>Select an authorized institution to continue.</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : !options ? (
            <p role="status">Loading complaint permissions…</p>
          ) : !allowed ? (
            <p role="alert">
              Access requires the matching membership role and MFA for administrative actions.
            </p>
          ) : submit ? (
            <Panel>
              <Submit institutionId={institutionId} options={options} />
            </Panel>
          ) : complaintId ? (
            <CaseView
              key={complaintId}
              role={role}
              institutionId={institutionId}
              complaintId={complaintId}
              options={options}
            />
          ) : (
            <Queue role={role} institutionId={institutionId} options={options} />
          )}
        </div>
      </div>
    </PublicFrame>
  )
}
