import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ActionLink,
  Button,
  CloseModal,
  Badge,
  Directory,
  Empty,
  Field,
  FilePreview,
  Heading,
  Modal,
  Panel,
  Upload,
  type Column,
} from '../components/ui'
import {
  date,
  demoInstitution,
  isOpen,
  people,
  priorities,
  roleCases,
  shortDate,
  type Complaint,
  type Role,
  type Status,
} from '../demo/data'
import { useDemo } from '../demo/store'
import { portalPath } from './navigation'

export function CaseDirectory({
  role,
  history = false,
  feedback = false,
}: {
  role: Role
  history?: boolean
  feedback?: boolean
}) {
  const { data } = useDemo()
  const [priority, setPriority] = useState('')
  const [category, setCategory] = useState('')
  const all = roleCases(data.complaints, role).filter((c) => (!history && !feedback) || !isOpen(c))
  const rows = all.filter(
    (c) => (!priority || c.priority === priority) && (!category || c.category === category),
  )
  const columns: Column<Complaint>[] = [
    {
      label: 'Complaint',
      value: (c) => c.id + ' ' + c.title,
      render: (c) => (
        <Link className="record-link" to={portalPath(role, 'complaints/' + c.id)}>
          <strong>{c.title}</strong>
          <small>{c.id}</small>
        </Link>
      ),
    },
    { label: 'Category', value: (c) => c.category },
    { label: 'Status', value: (c) => c.status, render: (c) => <Badge>{c.status}</Badge> },
    { label: 'Priority', value: (c) => c.priority, render: (c) => <Badge>{c.priority}</Badge> },
    ...(role === 'student'
      ? [
          {
            label: 'Updated',
            value: (c: Complaint) => c.updated,
            render: (c: Complaint) => shortDate(c.updated),
          },
        ]
      : [
          { label: 'Officer', value: (c: Complaint) => c.officer || 'Unassigned' },
          {
            label: 'SLA',
            value: (c: Complaint) =>
              !isOpen(c) ? 'Complete' : c.due < date() ? 'Overdue' : shortDate(c.due),
          },
        ]),
  ]
  if (feedback) columns.push({ label: 'Feedback', value: (c) => (c.rating ? c.rating + '/5' : 'Available') })
  return (
    <>
      <Heading
        title={
          history
            ? 'Work history'
            : feedback
              ? 'Feedback'
              : role === 'student'
                ? 'My complaints'
                : role === 'officer'
                  ? 'Assigned complaints'
                  : 'Complaint management'
        }
        description="Search complaints and open a case to see its latest activity."
      >
        {role === 'student' && (
          <Link className="button primary" to={portalPath(role, 'submit')}>
            Submit complaint
          </Link>
        )}
      </Heading>
      <Panel>
        <div className="toolbar secondary-toolbar">
          <select
            aria-label="Filter by priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="">All priorities</option>
            {priorities.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {[...new Set(all.map((c) => c.category))].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </div>
        <Directory rows={rows} columns={columns} filter={(c) => c.status} />
      </Panel>
    </>
  )
}
const steps = [
  'Category',
  'Details',
  'Institution structure',
  'Priority',
  'Confidentiality',
  'Attachments',
  'Review',
]
export function SubmitComplaint() {
  const { data, change, rememberFiles, notify } = useDemo()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [values, setValues] = useState({
    category: '',
    title: '',
    description: '',
    unit: '',
    priority: 'Normal',
    confidential: 'Identified',
  })
  const [files, setFiles] = useState<File[]>([])
  const field = (key: keyof typeof values, value: string) => setValues((v) => ({ ...v, [key]: value }))
  const sensitive = data.records.categories.some(
    (c) => c.name === values.category && c.detail === 'Sensitive',
  )
  const categoryIsConfidential = sensitive || values.confidential === 'Confidential'
  const id = 'SR-' + (Math.max(1042, ...data.complaints.map((c) => Number(c.id.slice(3)))) + 1)
  return (
    <>
      <Heading
        title="Submit a complaint"
        description="Tell your institution what happened so it can route your complaint to the right team."
      />
      <Panel>
        <div className="wizard">
          <StepProgress steps={steps} step={step} />
          <h2>{steps[step]}</h2>
          <form
            className="stack"
            key={step}
            onSubmit={(e) => {
              e.preventDefault()
              if (step < steps.length - 1) {
                setStep(step + 1)
                return
              }
              rememberFiles(files, id)
              change((d) => ({
                ...d,
                complaints: [
                  {
                    ...values,
                    id,
                    institution: demoInstitution,
                    student: people.student,
                    status: 'New',
                    officer: '',
                    confidential: categoryIsConfidential,
                    created: date(),
                    updated: date(),
                    due: date(values.priority === 'Urgent' ? 1 : 3),
                    attachments: files.map((f) => f.name),
                    entries: [{ at: date(), kind: 'activity', text: 'Complaint submitted' }],
                    resolution: '',
                    rating: 0,
                  },
                  ...d.complaints,
                ],
              }))
              notify('Demo complaint submitted. Your tracking ID is ' + id + '.')
              navigate(portalPath('student', 'complaints/' + id))
            }}
          >
            {step === 0 && (
              <Field label="Complaint category">
                <select required value={values.category} onChange={(e) => field('category', e.target.value)}>
                  <option value="">Choose a category</option>
                  {data.records.categories
                    .filter((c) => c.status === 'Active')
                    .map((c) => (
                      <option key={c.id}>{c.name}</option>
                    ))}
                </select>
              </Field>
            )}
            {step === 1 && (
              <>
                <Field label="Complaint title">
                  <input
                    required
                    minLength={5}
                    maxLength={120}
                    value={values.title}
                    onChange={(e) => field('title', e.target.value)}
                  />
                </Field>
                <Field label="What happened?">
                  <textarea
                    required
                    minLength={15}
                    value={values.description}
                    onChange={(e) => field('description', e.target.value)}
                  />
                </Field>
              </>
            )}
            {step === 2 && (
              <Field label="Organizational unit">
                <select required value={values.unit} onChange={(e) => field('unit', e.target.value)}>
                  <option value="">Choose a unit</option>
                  {data.records.structure
                    .filter((r) => r.status === 'Active')
                    .map((r) => (
                      <option key={r.id}>{r.name}</option>
                    ))}
                </select>
              </Field>
            )}
            {step === 3 && (
              <Field label="Suggested priority">
                <select value={values.priority} onChange={(e) => field('priority', e.target.value)}>
                  {priorities.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Field>
            )}
            {step === 4 && (
              <>
                <Field label="How should your complaint be identified?">
                  <select
                    disabled={sensitive}
                    value={sensitive ? 'Confidential' : values.confidential}
                    onChange={(e) => field('confidential', e.target.value)}
                  >
                    <option>Identified</option>
                    <option>Confidential</option>
                  </select>
                </Field>
                {sensitive && <p>This sensitive category requires confidential handling.</p>}
                <p>Confidential complaints hide your identity from the assigned officer in this demo.</p>
                <p>Names or identifying details in descriptions, messages or files may reveal your identity.</p>
              </>
            )}
            {step === 5 && <Upload files={files} onChange={setFiles} />}
            {step === 6 && (
              <>
                <dl className="details">
                  {Object.entries(values).map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{key === 'confidential' && categoryIsConfidential ? 'Confidential' : value}</dd>
                    </div>
                  ))}
                </dl>
                <p>{files.length ? files.map((f) => f.name).join(', ') : 'No attachments selected'}</p>
                <label className="check">
                  <input type="checkbox" required /> I have reviewed these details.
                </label>
              </>
            )}
            <div className="button-row">
              <button className="button" type="button" disabled={!step} onClick={() => setStep(step - 1)}>
                Back
              </button>
              <button className="button primary">{step === 6 ? 'Submit demo complaint' : 'Continue'}</button>
            </div>
          </form>
        </div>
      </Panel>
    </>
  )
}
export function StepProgress({ steps, step }: { steps: string[]; step: number }) {
  return (
    <div className="progress">
      <div>
        <span>
          Step {step + 1} of {steps.length}
        </span>
        <span>{steps[step]}</span>
      </div>
      <progress aria-label="Form progress" value={step + 1} max={steps.length} />
    </div>
  )
}
export function CaseWorkspace({ role, id }: { role: Role; id: string }) {
  const { data, updateComplaint, files } = useDemo()
  const [tab, setTab] = useState('Activity')
  const complaint = roleCases(data.complaints, role).find((c) => c.id === id)
  if (!complaint)
    return (
      <>
        <Heading title="Complaint unavailable" />
        <Empty message="This complaint is outside your current demo workspace or could not be found." />
        <ActionLink appearance="outline" to={portalPath(role, 'complaints')}>
          Return to complaints
        </ActionLink>
      </>
    )
  const c = complaint
  const admin = role === 'institution-admin'
  const officer = role === 'officer'
  const windowDays = Number(
    data.settings['institution-admin/settings/Organization and complaints/Reopening window (days)'] || 14,
  )
  const canReopen = Date.parse(c.closedAt || c.updated) >= Date.parse(date(-windowDays))
  const transition = (status: Status, text: string) =>
    updateComplaint(
      id,
      {
        status,
        ...(status === 'Closed'
          ? { closedAt: date() }
          : status === 'In progress'
            ? { closedAt: undefined }
            : {}),
      },
      text,
    )
  return (
    <>
      <ActionLink appearance="outline" to={portalPath(role, 'complaints')}>
        Back to complaints
      </ActionLink>
      <Heading title={c.title} description={c.id + ' · Updated ' + shortDate(c.updated)}>
        <Badge>{c.status}</Badge>
      </Heading>
      <div className="content-grid">
        <div className="stack">
          <Panel title="Complaint details">
            <p>{c.description}</p>
            <dl className="details">
              <div>
                <dt>Category</dt>
                <dd>{c.category}</dd>
              </div>
              <div>
                <dt>Institution unit</dt>
                <dd>{c.unit}</dd>
              </div>
              <div>
                <dt>Priority</dt>
                <dd>
                  <Badge>{c.priority}</Badge>
                </dd>
              </div>
              <div>
                <dt>Confidentiality</dt>
                <dd>{c.confidential ? 'Confidential' : 'Identified'}</dd>
              </div>
              {role !== 'student' && (
                <div>
                  <dt>Student</dt>
                  <dd>{c.confidential && !admin ? 'Identity withheld' : c.student}</dd>
                </div>
              )}
            </dl>
          </Panel>
          <Panel title="Case workspace">
            <div className="tabs" aria-label="Workspace section">
              {[
                'Activity',
                'Messages',
                ...(admin || officer ? ['Internal notes'] : []),
                'Attachments',
                'Resolution',
              ].map((value) => (
                <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>
                  {value}
                </button>
              ))}
            </div>
            {tab === 'Attachments' ? (
              c.attachments.length ? (
                c.attachments.map((name) => (
                  <div key={name} className="file-row">
                    <span>{name}</span>
                    {files[id + '/' + name] ? (
                      <FilePreview file={files[id + '/' + name]} />
                    ) : (
                      <small>Preview is available in the original session.</small>
                    )}
                  </div>
                ))
              ) : (
                <Empty title="No attachments" message="Files attached to this complaint will appear here." />
              )
            ) : tab === 'Resolution' ? (
              <div className="stack">
                <p>{c.resolution || 'A resolution has yet to be submitted.'}</p>
                {c.rating > 0 && <p>Student rating: {c.rating}/5</p>}
              </div>
            ) : (
              <>
                {!c.entries.some(
                  (entry) =>
                    entry.kind ===
                    (tab === 'Activity' ? 'activity' : tab === 'Messages' ? 'message' : 'note'),
                ) && (
                  <Empty
                    title={tab === 'Messages' ? 'No messages yet' : 'No notes yet'}
                    message="New entries will appear here."
                  />
                )}
                <ol className="timeline">
                  {c.entries
                    .filter(
                      (entry) =>
                        entry.kind ===
                        (tab === 'Activity' ? 'activity' : tab === 'Messages' ? 'message' : 'note'),
                    )
                    .map((entry, i) => (
                      <li key={entry.at + i}>
                        <strong>{entry.text}</strong>
                        <small>{shortDate(entry.at)}</small>
                      </li>
                    ))}
                </ol>
                {tab !== 'Activity' && (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const text = String(new FormData(form).get('text')).trim()
                      if (text)
                        updateComplaint(
                          id,
                          {},
                          (tab === 'Messages'
                            ? (role === 'student' && c.confidential ? 'Student' : people[role]) + ': '
                            : '') + text,
                          tab === 'Messages' ? 'message' : 'note',
                        )
                      form.reset()
                    }}
                  >
                    <Field label={tab === 'Messages' ? 'Write a demo message' : 'Add an internal note'}>
                      <textarea name="text" required />
                    </Field>
                    <button className="button">Save {tab === 'Messages' ? 'message' : 'note'}</button>
                  </form>
                )}
              </>
            )}
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Assignment and SLA">
            <dl className="details">
              <div>
                <dt>Assigned officer</dt>
                <dd>{c.officer || 'Unassigned'}</dd>
              </div>
              <div>
                <dt>Resolution due</dt>
                <dd>
                  {shortDate(c.due)} {isOpen(c) && c.due < date() && <Badge>Overdue</Badge>}
                </dd>
              </div>
            </dl>
          </Panel>
          <Panel title="Available actions">
            <div className="stack">
              {admin && (
                <>
                  <Modal
                    title={c.officer ? 'Reassign officer' : 'Assign officer'}
                    trigger={
                      <button className="button primary">
                        {c.officer ? 'Reassign officer' : 'Assign officer'}
                      </button>
                    }
                  >
                    <form
                      className="stack"
                      action={(form) => {
                        const officer = String(form.get('officer'))
                        updateComplaint(
                          id,
                          {
                            officer,
                            status: ['New', 'Pending review', 'Assigned'].includes(c.status)
                              ? 'Assigned'
                              : c.status,
                          },
                          'Assigned to ' + officer,
                        )
                      }}
                    >
                      <Field label="Officer">
                        <select name="officer" required defaultValue={c.officer}>
                          <option value="">Choose an officer</option>
                          {data.records.staff
                            .filter((r) => r.status === 'Active' && r.detail === 'Officer')
                            .map((r) => (
                              <option key={r.id}>{r.name}</option>
                            ))}
                        </select>
                      </Field>
                      <button className="button primary">Save assignment</button>
                    </form>
                  </Modal>
                  <Field label="Priority">
                    <select
                      value={c.priority}
                      onChange={(e) =>
                        updateComplaint(
                          id,
                          { priority: e.target.value },
                          'Priority changed to ' + e.target.value,
                        )
                      }
                    >
                      {priorities.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </Field>
                  {c.status === 'New' && (
                    <button
                      className="button"
                      onClick={() => transition('Pending review', 'Complaint marked for review')}
                    >
                      Mark for review
                    </button>
                  )}
                  {c.status === 'Awaiting closure' && (
                    <>
                      <Action
                        title="Approve closure"
                        onSave={(text) => transition('Closed', 'Closure approved: ' + text)}
                      />
                      <Action
                        title="Return for revision"
                        onSave={(text) => transition('In progress', 'Resolution returned: ' + text)}
                      />
                    </>
                  )}
                  {c.status === 'Reopening requested' && (
                    <>
                      <Action
                        title="Approve reopening"
                        onSave={(text) => transition('In progress', 'Reopening approved: ' + text)}
                      />
                      <Action
                        title="Decline reopening"
                        destructive
                        onSave={(text) => transition('Closed', 'Reopening declined: ' + text)}
                      />
                    </>
                  )}
                </>
              )}
              {officer && c.status === 'Assigned' && (
                <button
                  className="button primary"
                  onClick={() => transition('In progress', 'Officer started work')}
                >
                  Start work
                </button>
              )}
              {officer && c.status === 'In progress' && (
                <>
                  <Action title="Add progress update" onSave={(text) => updateComplaint(id, {}, text)} />
                  <Action
                    title="Submit resolution"
                    onSave={(text) =>
                      updateComplaint(
                        id,
                        { status: 'Awaiting closure', resolution: text },
                        'Resolution submitted for administrator review',
                      )
                    }
                  />
                </>
              )}
              {role === 'student' && !isOpen(c) && (
                <>
                  {canReopen ? (
                    <Action
                      title="Request reopening"
                      onSave={(text) =>
                        transition('Reopening requested', 'Student requested reopening: ' + text)
                      }
                    />
                  ) : (
                    <p>The reopening window has ended.</p>
                  )}
                  <Modal
                    title="Rate your experience"
                    trigger={
                      <button className="button">{c.rating ? 'Update feedback' : 'Leave feedback'}</button>
                    }
                  >
                    <form
                      className="stack"
                      action={(form) =>
                        updateComplaint(id, { rating: Number(form.get('rating')) }, 'Student feedback saved')
                      }
                    >
                      <Field label="Rating">
                        <select name="rating" defaultValue={c.rating || 5}>
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </Field>
                      <button className="button primary">Save rating</button>
                    </form>
                  </Modal>
                </>
              )}
              {((role === 'student' && isOpen(c)) ||
                (officer && !['Assigned', 'In progress'].includes(c.status))) && (
                <p>There are no status actions available for this case.</p>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}
export function Action({
  title,
  onSave,
  destructive = false,
}: {
  title: string
  onSave: (text: string) => void
  destructive?: boolean
}) {
  return (
    <Modal
      title={title}
      trigger={<Button appearance={destructive ? 'destructive' : 'outline'}>{title}</Button>}
    >
      <form
        className="stack"
        action={(form) => {
          const text = String(form.get('reason')).trim()
          if (text) onSave(text)
        }}
      >
        <Field label="Details">
          <textarea name="reason" required minLength={3} />
        </Field>
        <div className="button-row">
          <Button appearance={destructive ? 'destructive' : 'primary'} type="submit">
            {title}
          </Button>
          <CloseModal asChild>
            <Button appearance="outline">Cancel</Button>
          </CloseModal>
        </div>
      </form>
    </Modal>
  )
}
