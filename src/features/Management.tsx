import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ActionLink,
  Badge,
  Directory,
  Empty,
  Field,
  FilePreview,
  Heading,
  Modal,
  Panel,
} from '../components/ui'
import { date, isOpen, people, roleCases, shortDate, type RecordItem, type Role } from '../demo/data'
import { useDemo } from '../demo/store'
import { Action } from './Complaints'
import { portalPath } from './navigation'

const configs: Record<string, { singular: string; detail: string; options: string[]; create: boolean }> = {
  students: {
    singular: 'student',
    detail: 'Matric/admission number',
    options: ['Pending activation', 'Active', 'Suspended'],
    create: true,
  },
  staff: {
    singular: 'staff member',
    detail: 'Role',
    options: ['Invited', 'Active', 'Suspended'],
    create: true,
  },
  structure: {
    singular: 'organizational unit',
    detail: 'Unit type',
    options: ['Active', 'Inactive'],
    create: true,
  },
  categories: {
    singular: 'complaint category',
    detail: 'Visibility',
    options: ['Active', 'Inactive'],
    create: true,
  },
  sla: {
    singular: 'SLA policy or rule',
    detail: 'Targets or escalation condition',
    options: ['Active', 'Inactive'],
    create: true,
  },
  applications: {
    singular: 'application',
    detail: 'Institution type and location',
    options: ['Pending review', 'Approved', 'Rejected', 'Evidence requested'],
    create: false,
  },
  institutions: {
    singular: 'institution',
    detail: 'Code and institution type',
    options: ['Approved', 'Suspended'],
    create: false,
  },
  appeals: {
    singular: 'appeal',
    detail: 'Appeal reason',
    options: ['Pending review', 'Approved', 'Rejected'],
    create: false,
  },
  security: {
    singular: 'security event',
    detail: 'Event context',
    options: ['Open', 'Reviewed'],
    create: false,
  },
  incidents: {
    singular: 'incident',
    detail: 'Impact and response',
    options: ['Investigating', 'Operational', 'Unavailable', 'Resolved'],
    create: true,
  },
  announcements: {
    singular: 'announcement',
    detail: 'Announcement message',
    options: ['Draft', 'Published'],
    create: true,
  },
  'feature-flags': {
    singular: 'feature flag',
    detail: 'Feature scope',
    options: ['Active', 'Inactive'],
    create: false,
  },
}
export function Management({
  module,
  role,
  title,
  id,
}: {
  module: string
  role: Role
  title: string
  id?: string
}) {
  const { data, saveRecord, change, notify, files } = useDemo()
  const cfg = configs[module]
  const records = data.records[module] ?? []
  const record = records.find((row) => row.id === id)
  const update = (status: string, reason = '') => {
    if (!record) return
    change((previous) => {
      const next = {
        ...previous.records,
        [module]: previous.records[module].map((r) => (r.id === record.id ? { ...r, status } : r)),
      }
      if (
        module === 'applications' &&
        status === 'Approved' &&
        !next.institutions.some((item) => item.name === record.name)
      )
        next.institutions = [
          { ...record, id: crypto.randomUUID(), created: date(), status },
          ...next.institutions,
        ]
      if (module === 'appeals' && status === 'Approved')
        next.institutions = next.institutions.map((item) =>
          item.name === record.name ? { ...item, status: 'Approved' } : item,
        )
      const auditKey = role === 'platform-admin' ? 'platform-audit' : 'admin-audit'
      next[auditKey] = [
        {
          id: crypto.randomUUID(),
          name: record.name,
          detail: status + (reason ? ' · ' + reason : ''),
          status: shortDate(date()),
        },
        ...(next[auditKey] ?? []),
      ]
      return { ...previous, records: next }
    })
    notify('Demo status updated to ' + status.toLowerCase() + '.')
  }
  const move = (target: RecordItem, direction: number) =>
    change((previous) => {
      const values = [...previous.records[module]]
      const index = values.findIndex((r) => r.id === target.id)
      const neighbor = index + direction
      if (neighbor < 0 || neighbor >= values.length) return previous
      const adjacent = values[neighbor]
      values[neighbor] = target
      values[index] = adjacent
      return { ...previous, records: { ...previous.records, [module]: values } }
    })
  if (id) {
    if (!record)
      return (
        <>
          <Heading title="Record unavailable" />
          <Empty message="This demo record could not be found." />
          <ActionLink appearance="outline" to={portalPath(role, module)}>
            Back to {title.toLowerCase()}
          </ActionLink>
        </>
      )
    return (
      <>
        <ActionLink appearance="outline" to={portalPath(role, module)}>
          Back to {title.toLowerCase()}
        </ActionLink>
        <Heading title={record.name} description={record.detail}>
          <Badge>{record.status}</Badge>
        </Heading>
        <div className="content-grid">
          <Panel title="Record details">
            <dl className="details">
              <div>
                <dt>Reference</dt>
                <dd>{record.id}</dd>
              </div>
              <div>
                <dt>{cfg.detail}</dt>
                <dd>{record.detail}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{record.status}</dd>
              </div>
            </dl>
            {module === 'applications' && (
              <>
                <h3>Verification evidence</h3>
                <p>
                  {data.settings['application-evidence-' + id] ||
                    'Sample registration evidence · institution identification and representative authorization.'}
                </p>
                <p>{data.settings['application-representative-' + id]}</p>
                {(JSON.parse(data.settings['application-files-' + id] || '[]') as string[]).map((name) => (
                  <div className="file-row" key={name}>
                    <span>{name}</span>
                    {files[id + '/' + name] ? (
                      <FilePreview file={files[id + '/' + name]} />
                    ) : (
                      <small>Preview is available in the original session.</small>
                    )}
                  </div>
                ))}
                <p>Secure document retrieval requires a backend.</p>
              </>
            )}
            {module === 'staff' && (
              <SettingsFields
                scope={'staff-' + id}
                fields={['View complaints', 'Assign complaints', 'Approve closures', 'Manage users']}
                toggles
              />
            )}
          </Panel>
          <Panel title="Actions">
            <div className="stack">
              {cfg.create && <Editor cfg={cfg} record={record} module={module} />}
              {cfg.options
                .filter((option) => option !== record.status)
                .map((status) => (
                  <Action
                    title={
                      status === 'Approved' && module === 'institutions'
                        ? 'Reactivate institution'
                        : 'Mark as ' + status.toLowerCase()
                    }
                    key={status}
                    destructive={['Rejected', 'Suspended'].includes(status)}
                    onSave={(reason) => update(status, reason)}
                  />
                ))}
            </div>
          </Panel>
          {role === 'platform-admin' && (
            <Panel title="Review history">
              <div className="row-list">
                {(data.records['platform-audit'] ?? [])
                  .filter((item) => item.name === record.name)
                  .map((item) => (
                    <p key={item.id}>
                      {item.status} · {item.detail}
                    </p>
                  ))}
              </div>
              <small>Demo status decisions are recorded here.</small>
            </Panel>
          )}
        </div>
      </>
    )
  }
  return (
    <>
      <Heading
        title={title}
        description={
          module === 'sla'
            ? 'Set response targets, resolution targets, and escalation rules.'
            : 'Review and manage ' + title.toLowerCase() + ' in this demo workspace.'
        }
      >
        <div className="button-row">
          {module === 'students' && <CsvImport />}
          {cfg.create && <Editor cfg={cfg} module={module} />}
        </div>
      </Heading>
      <Panel>
        <Directory
          rows={records}
          filter={(r) => r.status}
          columns={[
            {
              label: 'Name',
              value: (r) => r.name,
              render: (r) => (
                <Link className="record-link" to={portalPath(role, module + '/' + r.id)}>
                  {r.name}
                </Link>
              ),
            },
            { label: cfg.detail, value: (r) => r.detail },
            { label: 'Status', value: (r) => r.status, render: (r) => <Badge>{r.status}</Badge> },
            ...(module === 'categories'
              ? [
                  {
                    label: 'Display order',
                    value: (r: RecordItem) => String(records.indexOf(r) + 1),
                    render: (r: RecordItem) => (
                      <div className="button-row">
                        <button
                          className="button quiet"
                          disabled={records.indexOf(r) === 0}
                          onClick={() => move(r, -1)}
                        >
                          Move up
                        </button>
                        <button
                          className="button quiet"
                          disabled={records.indexOf(r) === records.length - 1}
                          onClick={() => move(r, 1)}
                        >
                          Move down
                        </button>
                      </div>
                    ),
                  },
                ]
              : []),
            ...(module === 'feature-flags'
              ? [
                  {
                    label: 'Toggle',
                    value: (r: RecordItem) => r.status,
                    render: (r: RecordItem) => (
                      <button
                        className="button"
                        onClick={() =>
                          saveRecord(module, { ...r, status: r.status === 'Active' ? 'Inactive' : 'Active' })
                        }
                      >
                        {r.status === 'Active' ? 'Disable' : 'Enable'}
                      </button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Panel>
      {module === 'sla' && (
        <Panel title="Overdue cases and escalation history">
          <div className="row-list">
            {roleCases(data.complaints, role)
              .filter((c) => isOpen(c) && c.due < date())
              .map((c) => (
                <Link key={c.id} to={portalPath(role, 'complaints/' + c.id)}>
                  <strong>{c.title}</strong>
                  <Badge>Overdue</Badge>
                </Link>
              ))}
          </div>
          <p>Automatic escalation delivery requires a backend.</p>
        </Panel>
      )}
      {module === 'security' && (
        <>
          <Panel title="MFA and sessions">
            <SettingsFields
              scope="platform-security"
              fields={['Require MFA', 'Prompt for a new device']}
              toggles
            />
            <p>Session revocation and real authentication require a backend.</p>
          </Panel>
          <Audit platform />
        </>
      )}
    </>
  )
}
function Editor({
  cfg,
  module,
  record,
}: {
  cfg: (typeof configs)[string]
  module: string
  record?: RecordItem
}) {
  const { saveRecord } = useDemo()
  const title = record
    ? 'Edit ' + cfg.singular
    : module === 'staff'
      ? 'Invite staff member'
      : 'Add ' + cfg.singular
  const choices =
    module === 'staff'
      ? ['Officer', 'Institution Admin']
      : module === 'structure'
        ? ['Faculty', 'Department', 'Programme', 'Level', 'School', 'Section', 'Class', 'Other']
        : module === 'categories'
          ? ['Standard', 'Sensitive']
          : null
  return (
    <Modal title={title} trigger={<button className="button primary">{title}</button>}>
      <form
        className="stack"
        action={(form) =>
          saveRecord(module, {
            id: record?.id || crypto.randomUUID(),
            name: String(form.get('name')).trim(),
            detail: String(form.get('detail')).trim(),
            status: String(form.get('status')),
          })
        }
      >
        <Field label="Name">
          <input name="name" required pattern=".*\\S.*" defaultValue={record?.name} />
        </Field>
        <Field label={cfg.detail}>
          {choices ? (
            <select name="detail" defaultValue={record?.detail}>
              {choices.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          ) : (
            <input name="detail" required defaultValue={record?.detail} />
          )}
        </Field>
        {module === 'staff' && !record && (
          <Field label="Invitation email">
            <input required type="email" placeholder="officer@example.test" />
          </Field>
        )}
        <Field label="Status">
          <select name="status" defaultValue={record?.status}>
            {cfg.options.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
        {module === 'staff' && !record && (
          <small>Invitation delivery requires a backend. This saves a demo invitation record.</small>
        )}
        <button className="button primary">Save demo record</button>
      </form>
    </Modal>
  )
}
function parseCsv(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (char === ',' || char === '\n')) {
      row.push(value.trim())
      value = ''
      if (char === '\n') {
        rows.push(row)
        row = []
      }
    } else value += char
  }
  rows.push([...row, value.trim()])
  return { rows: rows.filter((parts) => parts.some(Boolean)), quoted }
}
function CsvImport() {
  const { data, change, notify } = useDemo()
  const [rows, setRows] = useState<RecordItem[]>([])
  const [errors, setErrors] = useState<string[]>([])
  return (
    <Modal
      title="Import students from CSV"
      trigger={
        <button
          className="button"
          onClick={() => {
            setRows([])
            setErrors([])
          }}
        >
          Import CSV
        </button>
      }
    >
      <form
        className="stack"
        action={() => {
          change((previous) => ({
            ...previous,
            records: { ...previous.records, students: [...rows, ...previous.records.students] },
          }))
          notify(rows.length + ' demo students imported.')
        }}
      >
        <p>
          Provide two columns with the header <code>name,matric</code>. Review the preview before importing.
        </p>
        <Field label="CSV file">
          <input
            type="file"
            accept=".csv,text/csv"
            required
            onChange={async (e) => {
              const file = e.target.files?.[0]
              setRows([])
              setErrors([])
              if (!file) return
              try {
                const parsed = parseCsv((await file.text()).replace(/^\uFEFF/, ''))
                const [header, ...lines] = parsed.rows
                if (parsed.quoted || header?.join(',').toLowerCase() !== 'name,matric') {
                  setErrors(['Use a valid CSV with the header name,matric.'])
                  return
                }
                const seen = new Set(data.records.students.map((r) => r.detail.toLowerCase()))
                const errors: string[] = []
                const rows = lines.flatMap(([name, matric, ...extra], index) => {
                  if (!name || !matric || extra.length || seen.has(matric.toLowerCase())) {
                    errors.push('Row ' + (index + 2) + ' has missing, extra, or duplicate values.')
                    return []
                  }
                  seen.add(matric.toLowerCase())
                  return [{ id: crypto.randomUUID(), name, detail: matric, status: 'Pending activation' }]
                })
                setRows(rows)
                setErrors(lines.length ? errors : ['The file contains no student rows.'])
              } catch {
                setErrors(['The file could not be read. Try another CSV.'])
              }
            }}
          />
        </Field>
        {errors.length > 0 && (
          <ul role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {rows.length > 0 && (
          <div className="row-list">
            {rows.slice(0, 8).map((r) => (
              <p key={r.id}>
                {r.name} · {r.detail}
              </p>
            ))}
          </div>
        )}
        <button className="button primary" disabled={!rows.length || !!errors.length}>
          Import {rows.length || ''} students
        </button>
      </form>
    </Modal>
  )
}
const choices: Record<string, string[]> = {
  'Default priority': ['Normal', 'Low', 'High', 'Urgent'],
  'Default SLA target': ['72 hours', '48 hours', '24 hours'],
  'MFA policy': ['Optional', 'Required'],
  'MFA preference': ['Enabled', 'Disabled'],
  'Sign-in alerts': ['Enabled', 'Disabled'],
  Language: ['English'],
  'Notification preferences': ['In-app only', 'In-app and requested email'],
}
const defaults: Record<string, string> = {
  'Reopening window (days)': '14',
  'Data retention (days)': '365',
  'Brand color': '#087c58',
  'Institution name': 'Northbridge University',
  'Time zone': 'UTC',
}
export function SettingsFields({
  scope,
  fields,
  toggles = false,
}: {
  scope: string
  fields: string[]
  toggles?: boolean
}) {
  const { data, change, notify } = useDemo()
  return (
    <form
      className="stack"
      action={(form) => {
        change((previous) => ({
          ...previous,
          settings: {
            ...previous.settings,
            ...Object.fromEntries(
              fields.map((field) => [scope + '/' + field, String(form.get(field) ?? '').trim()]),
            ),
          },
        }))
        notify('Demo settings saved.')
      }}
    >
      {fields.map((field) => {
        const value = data.settings[scope + '/' + field] ?? defaults[field] ?? ''
        const options = toggles ? ['Enabled', 'Disabled'] : choices[field]
        const type = /email/i.test(field)
          ? 'email'
          : /\(days\)|timeout/i.test(field)
            ? 'number'
            : /color/i.test(field)
              ? 'color'
              : /phone/i.test(field)
                ? 'tel'
                : 'text'
        return (
          <Field key={field} label={field}>
            {options ? (
              <select name={field} defaultValue={value || options[0]}>
                {options.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            ) : (
              <input name={field} type={type} min={type === 'number' ? 1 : undefined} defaultValue={value} />
            )}
          </Field>
        )
      })}
      <button className="button primary">Save demo settings</button>
    </form>
  )
}
export function SettingsPage({ role, page, title }: { role: Role; page: string; title: string }) {
  const groups =
    page === 'profile'
      ? { 'Personal details': ['Display name', 'Email address', 'Phone number'] }
      : page === 'security'
        ? {
            'Account security': ['MFA preference', 'Session timeout'],
            'Session activity': ['Sign-in alerts'],
          }
        : role === 'institution-admin'
          ? {
              'Institution profile and branding': [
                'Institution name',
                'Institution tagline',
                'Brand color',
                'Support email',
              ],
              'Organization and complaints': [
                'Default priority',
                'Custom fields',
                'Reopening window (days)',
                'Data retention (days)',
              ],
              'Notifications and SLA': ['Notification preferences', 'Default SLA target'],
              'Security, roles and permissions': [
                'Session timeout',
                'MFA policy',
                'Default staff permissions',
              ],
            }
          : role === 'platform-admin'
            ? { 'Platform preferences': ['Support email', 'Maintenance message', 'Default session timeout'] }
            : { Preferences: ['Language', 'Time zone', 'Notification email'] }
  return (
    <>
      <Heading
        title={title}
        description={
          page === 'profile'
            ? people[role] + ' · Demo account'
            : 'Adjust preferences for this demo workspace.'
        }
      />
      <div className="settings-grid">
        {Object.entries(groups).map(
          ([group, fields]) =>
            fields && (
              <Panel key={group} title={group}>
                <SettingsFields scope={role + '/' + page + '/' + group} fields={fields} />
              </Panel>
            ),
        )}
      </div>
    </>
  )
}
export function Audit({ platform = false }: { platform?: boolean }) {
  const { data } = useDemo()
  const rows = platform
    ? (data.records['platform-audit'] ?? [])
    : [
        ...(data.records['admin-audit'] ?? []),
        ...roleCases(data.complaints, 'institution-admin').flatMap((c) =>
          c.entries
            .filter((e) => e.kind === 'activity')
            .map((e, i) => ({ id: c.id + '-' + i, name: c.id, detail: e.text, status: shortDate(e.at) })),
        ),
      ]
  return (
    <Panel title="Administrative audit history">
      <Directory
        rows={rows}
        columns={[
          { label: 'Record', value: (r) => r.name },
          { label: 'Action', value: (r) => r.detail },
          { label: 'Date', value: (r) => r.status },
        ]}
      />
    </Panel>
  )
}
export function Notifications({ role }: { role: Role }) {
  const { data, change } = useDemo()
  const cases = roleCases(data.complaints, role)
  return (
    <>
      <Heading title="Notifications" description="Follow recent complaint updates.">
        <button
          className="button"
          onClick={() =>
            change((d) => ({
              ...d,
              read: [...new Set([...d.read, ...cases.map((c) => role + c.id + c.updated)])],
            }))
          }
        >
          Mark all as read
        </button>
      </Heading>
      <Panel>
        <div className="row-list">
          {cases.map((c) => (
            <Link
              key={c.id}
              to={portalPath(role, 'complaints/' + c.id)}
              onClick={() => change((d) => ({ ...d, read: [...d.read, role + c.id + c.updated] }))}
            >
              <span>
                <strong>{c.title}</strong>
                <small>
                  {c.status} · {shortDate(c.updated)}
                </small>
              </span>
              {!data.read.includes(role + c.id + c.updated) && <Badge>Unread</Badge>}
            </Link>
          ))}
          {!cases.length && <Empty title="No notifications" message="New updates will appear here." />}
        </div>
      </Panel>
    </>
  )
}
