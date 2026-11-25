import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionLink, Button, Field, Heading, Panel } from '../../components/ui'
import { PublicFrame } from '../Public'
import { SLAManagement, ComplaintNotifications } from '../complaint-workspace/CaseServices'
import { localClient } from '../onboarding/client'

type Entry = { id: string; name: string; active?: boolean; unit_type?: string }
type Settings = {
  timezone: string
  retention_days: number
  reopening_window_days: number
  branding_color: string
  contact_email: string | null
  priority_labels: Record<string, string>
}
type Options = {
  name: string
  settings: Settings | null
  categories: Entry[]
  units: Entry[]
  officers: Entry[]
}
type Cell = string | number | boolean | null
type Row = Record<string, Cell>
type Report = {
  metrics: Row
  groups: Row[]
  officers: Row[]
  reassignments: Row[]
  satisfaction: Row[]
  timezone: string
  from: string
  toExclusive: string
}
const priorities = ['low', 'normal', 'high', 'urgent']
const states = [
  'submitted',
  'under_review',
  'assigned',
  'in_progress',
  'resolution_submitted',
  'closed',
  'reopened',
]
const slaStates = ['met', 'missed', 'overdue', 'on_track', 'unconfigured']
const readable = (value: string) => value.replaceAll('_', ' ')
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Request failed.')
const formData = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget))
}
async function request<T>(
  scope: 'institution_management' | 'platform_governance',
  operation: string,
  data: Record<string, unknown> = {},
) {
  if (!localClient) throw new Error('Institution services are unavailable.')
  const response = await localClient.rpc(scope, { operation, data })
  if (response.error) throw new Error(response.error.message)
  return response.data as T
}
type Send = <T>(operation: string, data?: Record<string, unknown>) => Promise<T>

function useTask() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const run = async (work: () => Promise<void>, success = '') => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await work()
      setNotice(success)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, notice, run }
}

function Feedback({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </>
  )
}

function Records({ rows, columns }: { rows: Row[]; columns: string[] }) {
  return rows.length ? (
    <div className="row-list">
      {rows.map((row, index) => (
        <dl className="details" key={String(row.id ?? row.officer_id ?? index)}>
          {columns.map((key) => (
            <div key={key}>
              <dt>{readable(key)}</dt>
              <dd>
                {row[key] == null
                  ? '—'
                  : typeof row[key] === 'boolean'
                    ? row[key]
                      ? 'Yes'
                      : 'No'
                    : String(row[key])}
              </dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  ) : (
    <p>No records to show.</p>
  )
}

function Choice({ name, label, values }: { name: string; label: string; values: Entry[] }) {
  return (
    <Field label={label}>
      <select name={name}>
        <option value="">All</option>
        {values.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
    </Field>
  )
}

function Reports({ send, options }: { send: Send; options: Options }) {
  const [filters, setFilters] = useState<Record<string, FormDataEntryValue>>({})
  const [report, setReport] = useState<Report>()
  const task = useTask()
  const exportReport = (format: 'csv' | 'pdf') =>
    void task.run(async () => {
      const result = await send<{ content: string }>('export', { format, filters })
      const url = URL.createObjectURL(
        new Blob([result.content], {
          type: format === 'pdf' ? 'application/pdf' : 'text/csv;charset=utf-8',
        }),
      )
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'smartresolve-report.' + format
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'Report downloaded.')
  return (
    <div className="stack">
      <Panel title="Report filters">
        <form
          className="stack"
          onSubmit={(event) => {
            const selected = Object.fromEntries(
              Object.entries(formData(event)).filter(([, value]) => value !== ''),
            )
            void task.run(async () => {
              setReport(await send<Report>('analytics', { filters: selected }))
              setFilters(selected)
            })
          }}
        >
          <div className="content-grid">
            <Field label="From (inclusive)">
              <input type="date" name="from" />
            </Field>
            <Field label="To (exclusive)">
              <input type="date" name="to" />
            </Field>
            <Field label="Trend period">
              <select name="period">
                <option value="month">Monthly</option>
                <option value="quarter">Quarterly</option>
                <option value="year">Yearly</option>
              </select>
            </Field>
            <Choice
              label="Complaint status"
              name="status"
              values={states.map((id) => ({ id, name: readable(id) }))}
            />
            <Choice label="Category" name="categoryId" values={options.categories} />
            <Choice label="Department" name="unitId" values={options.units} />
            <Choice
              label="Priority"
              name="priority"
              values={[...priorities, 'unconfirmed'].map((id) => ({
                id,
                name: options.settings?.priority_labels[id] ?? readable(id),
              }))}
            />
            <Choice label="Current officer" name="officerId" values={options.officers} />
            <Choice
              label="SLA status"
              name="sla"
              values={slaStates.map((id) => ({ id, name: readable(id) }))}
            />
          </div>
          <div className="button-row">
            <Button type="submit" disabled={task.busy}>
              Generate report
            </Button>
            <Button
              appearance="outline"
              type="button"
              disabled={!report || task.busy}
              onClick={() => exportReport('csv')}
            >
              Download CSV
            </Button>
            <Button
              appearance="outline"
              type="button"
              disabled={!report || task.busy}
              onClick={() => exportReport('pdf')}
            >
              Download PDF summary
            </Button>
          </div>
          <Feedback {...task} />
        </form>
      </Panel>
      {report && (
        <>
          <Panel title="Complaint analytics">
            <p>
              {report.from} to {report.toExclusive} (exclusive) · {report.timezone}
            </p>
            <p>
              Reports exclude confidential complaints and suppress groups below five. Closure requires an
              accepted resolution.
            </p>
            <Records rows={[report.metrics]} columns={Object.keys(report.metrics)} />
          </Panel>
          <Panel title="Distributions and trends">
            <Records rows={report.groups} columns={['kind', 'label', 'total']} />
          </Panel>
          <Panel title="Officer workload">
            <Records
              rows={report.officers}
              columns={[
                'officer_name',
                'assigned',
                'active',
                'ended_assignments',
                'pending_reviews',
                'accepted_resolutions',
                'closed',
                'average_handling_hours',
                'sla_percent',
              ]}
            />
          </Panel>
          <Panel title="Recent ended assignments">
            <Records rows={report.reassignments} columns={['officer_name', 'assigned_at', 'ended_at']} />
          </Panel>
          <Panel title="Student satisfaction">
            <Records rows={report.satisfaction} columns={['period', 'rating', 'responses']} />
          </Panel>
        </>
      )}
    </div>
  )
}

function PagedRecords({ send, operation, columns }: { send: Send; operation: string; columns: string[] }) {
  const [rows, setRows] = useState<Row[]>()
  const [offset, setOffset] = useState(0)
  const task = useTask()
  const load = (next: number) =>
    void task.run(async () => {
      setRows(await send<Row[]>(operation, { offset: next }))
      setOffset(next)
    })
  return (
    <div className="stack">
      <div className="button-row">
        <Button appearance="outline" disabled={task.busy} onClick={() => load(offset)}>
          {rows ? 'Refresh' : 'Load records'}
        </Button>
        <Button appearance="outline" disabled={!offset || task.busy} onClick={() => load(offset - 50)}>
          Previous
        </Button>
        <Button
          appearance="outline"
          disabled={rows?.length !== 50 || offset >= 5000 || task.busy}
          onClick={() => load(offset + 50)}
        >
          Next
        </Button>
      </div>
      <Feedback {...task} />
      {rows && <Records rows={rows} columns={columns} />}
    </div>
  )
}

function DirectoryEditor({
  unit,
  entries,
  units,
  save,
}: {
  unit: boolean
  entries: Entry[]
  units: Entry[]
  save: (data: Record<string, unknown>) => void
}) {
  const [selected, setSelected] = useState('')
  const entry = entries.find((item) => item.id === selected)
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        const active = new FormData(event.currentTarget).has('active')
        save({ ...formData(event), id: selected, active })
      }}
    >
      <Field label={unit ? 'Organizational unit' : 'Complaint category'}>
        <select value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Create new</option>
          {entries.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="stack" key={selected}>
        <Field label="Name">
          <input name="name" required maxLength={unit ? 160 : 100} defaultValue={entry?.name} />
        </Field>
        {unit && (
          <Field label="Unit type">
            <input
              name="unitType"
              required
              maxLength={60}
              defaultValue={entry?.unit_type ?? 'Department'}
            />
          </Field>
        )}
        {unit && !selected && <Choice label="Parent unit (optional)" name="parentId" values={units} />}
        <label>
          <input type="checkbox" name="active" defaultChecked={entry?.active ?? true} /> Active
        </label>
      </div>
      <Button type="submit">{unit ? 'Save unit' : 'Save category'}</Button>
    </form>
  )
}

function InstitutionSettings({
  tenant,
  send,
  options,
  refresh,
}: {
  tenant: string
  send: Send
  options: Options
  refresh: () => Promise<void>
}) {
  const task = useTask()
  const setting = options.settings
  const save = (operation: string, fields: Record<string, unknown>) =>
    void task.run(async () => {
      await send(operation, fields)
      await refresh()
    }, 'Settings saved.')
  return (
    <div className="stack">
      <Panel title="Profile, branding, priorities and retention">
        <form
          className="stack"
          onSubmit={(event) => {
            const values = formData(event)
            save('save_settings', {
              ...values,
              priorities: Object.fromEntries(priorities.map((p) => [p, values[p]])),
            })
          }}
        >
          <div className="content-grid">
            <Field label="Institution name">
              <input name="name" required maxLength={200} defaultValue={options.name} />
            </Field>
            <Field label="Contact email">
              <input
                name="contact"
                type="email"
                maxLength={254}
                defaultValue={setting?.contact_email ?? ''}
              />
            </Field>
            <Field label="Brand color">
              <input name="color" type="color" defaultValue={setting?.branding_color ?? '#087C58'} />
            </Field>
            <Field label="IANA time zone">
              <input name="timezone" required defaultValue={setting?.timezone ?? 'UTC'} />
            </Field>
            <Field label="Retention days">
              <input
                name="retentionDays"
                type="number"
                required
                min={1}
                max={36500}
                defaultValue={setting?.retention_days ?? 365}
              />
            </Field>
            <Field label="Reopening window">
              <input
                name="reopeningDays"
                type="number"
                required
                min={0}
                max={365}
                defaultValue={setting?.reopening_window_days ?? 14}
              />
            </Field>
            {priorities.map((p) => (
              <Field key={p} label={p + ' priority label'}>
                <input name={p} required maxLength={40} defaultValue={setting?.priority_labels[p] ?? p} />
              </Field>
            ))}
          </div>
          <Button type="submit" disabled={task.busy}>
            Save institution settings
          </Button>
          <Feedback {...task} />
        </form>
      </Panel>
      <div className="content-grid">
        <Panel title="Organizational units">
          <DirectoryEditor
            unit
            entries={options.units}
            units={options.units}
            save={(data) => save('save_unit', data)}
          />
        </Panel>
        <Panel title="Complaint categories">
          <DirectoryEditor
            unit={false}
            entries={options.categories}
            units={[]}
            save={(data) => save('save_category', data)}
          />
        </Panel>
      </div>
      <Panel title="Retention and legal holds">
        <p>Eligibility is for review. No data is deleted here.</p>
        <PagedRecords
          send={send}
          operation="retention"
          columns={['id', 'tracking_reference', 'closed_at', 'eligible_at', 'held', 'eligible']}
        />
        <form
          className="stack"
          onSubmit={(event) => {
            const values = formData(event)
            save('legal_hold', { ...values, active: values.active === 'true' })
          }}
        >
          <Field label="Complaint ID">
            <input name="id" required pattern="[0-9a-fA-F-]{36}" />
          </Field>
          <Field label="Legal hold action">
            <select name="active">
              <option value="true">Place hold</option>
              <option value="false">Release hold</option>
            </select>
          </Field>
          <Field label="Required reason">
            <textarea name="reason" required maxLength={1000} />
          </Field>
          <Button type="submit" appearance="outline" disabled={task.busy}>
            Record legal hold decision
          </Button>
        </form>
      </Panel>
      <SLAManagement
        institutionId={tenant}
        categories={options.categories.filter((category) => category.active !== false)}
      />
      <ComplaintNotifications />
      <Panel title="Staff roles">
        <ActionLink appearance="outline" to="/onboarding/workspace">
          Open existing staff administration
        </ActionLink>
      </Panel>
    </div>
  )
}

export default function LocalManagement({ settings }: { settings: boolean }) {
  const [params] = useSearchParams()
  const tenant = params.get('institution') ?? ''
  const [options, setOptions] = useState<Options>()
  const [error, setError] = useState('')
  const send: Send = (operation, data) =>
    request('institution_management', operation, { ...data, institutionId: tenant })
  useEffect(() => {
    if (!localClient || !tenant) return
    let generation = 0
    const { data: listener } = localClient.auth.onAuthStateChange((_event, session) => {
      const requestId = ++generation
      if (!session) {
        setOptions(undefined)
        setError('Sign in with institution administration MFA.')
        return
      }
      void request<Options>('institution_management', 'options', { institutionId: tenant }).then(
        (result) => {
          if (requestId === generation) {
            setOptions(result)
            setError('')
          }
        },
        (err) => {
          if (requestId === generation) {
            setOptions(undefined)
            setError(errorMessage(err))
          }
        },
      )
    })
    return () => {
      generation += 1
      listener.subscription.unsubscribe()
    }
  }, [tenant])
  return (
    <PublicFrame>
      <div className="public-shell public-section narrow stack">
        <Heading
          title={settings ? 'Institution settings' : 'Reports and analytics'}
          description="Manage institution configuration and reports."
        />
        <div className="button-row">
          <ActionLink appearance="outline" to="/onboarding/workspace">
            Choose workspace
          </ActionLink>
          <ActionLink
            appearance="outline"
            to={
              '/portal/institution-admin/' +
              (settings ? 'reports' : 'settings') +
              '?institution=' +
              encodeURIComponent(tenant)
            }
          >
            {settings ? 'Reports and analytics' : 'Institution settings'}
          </ActionLink>
        </div>
        {error && <p role="alert">{error}</p>}
        {!tenant && <p>Select an institution in your workspace.</p>}
        {!localClient && (
          <p role="alert">Local management requires a loopback endpoint and publishable key.</p>
        )}
        {localClient && tenant && !error && !options && <p role="status">Loading institution settings…</p>}
        {options && (
          <>
            {settings ? (
              <InstitutionSettings
                tenant={tenant}
                send={send}
                options={options}
                refresh={async () => setOptions(await send<Options>('options'))}
              />
            ) : (
              <Reports send={send} options={options} />
            )}
            <Panel title="Institution audit history">
              <PagedRecords send={send} operation="audit" columns={['created_at', 'action']} />
            </Panel>
          </>
        )}
      </div>
    </PublicFrame>
  )
}

type Overview = { institutions: Row; applications: Row; operations: Row }
type Institution = { id: string; name: string; code: string; status: string }
type Detail = {
  complaintsLast30Days: number | null
  verification: Row[]
  governance: Row[]
  security: Row[]
}
export function PlatformManagement({ send = (operation, data) => request('platform_governance', operation, data) }: { send?: Send } = {}) {
  const [overview, setOverview] = useState<Overview>()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<Institution>()
  const [detail, setDetail] = useState<Detail>()
  const task = useTask()
  const load = (next: number) =>
    void task.run(async () => {
      const [summary, rows] = await Promise.all([
        send<Overview>('overview'),
        send<Institution[]>('institutions', { offset: next }),
      ])
      setOverview(summary)
      setInstitutions(rows)
      setOffset(next)
      setSelected(undefined)
      setDetail(undefined)
    })
  return (
    <div className="stack">
      <Panel title="Platform operations">
        <Button appearance="outline" disabled={task.busy} onClick={() => load(0)}>
          {overview ? 'Refresh platform overview' : 'Load platform overview'}
        </Button>
        <Feedback {...task} />
        {overview && (
          <div className="content-grid">
            {Object.entries(overview).map(([section, metrics]) => (
              <div key={section}>
                <h3>{section}</h3>
                <Records rows={[metrics]} columns={Object.keys(metrics)} />
              </div>
            ))}
          </div>
        )}
      </Panel>
      {overview && (
        <>
          <Panel title="Institution governance">
            <div className="stack">
              <Field label="Institution">
                <select
                  value={selected?.id ?? ''}
                  disabled={task.busy}
                  onChange={(event) => {
                    const institution = institutions.find((item) => item.id === event.target.value)
                    setSelected(institution)
                    setDetail(undefined)
                    if (institution)
                      void task.run(async () =>
                        setDetail(await send<Detail>('institution', { institutionId: institution.id })),
                      )
                  }}
                >
                  <option value="">Select an institution</option>
                  {institutions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.status}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="button-row">
                <Button
                  appearance="outline"
                  disabled={!offset || task.busy}
                  onClick={() => load(offset - 50)}
                >
                  Previous institutions
                </Button>
                <Button
                  appearance="outline"
                  disabled={institutions.length !== 50 || offset >= 5000 || task.busy}
                  onClick={() => load(offset + 50)}
                >
                  Next institutions
                </Button>
              </div>
              {selected && detail && (
                <>
                  <p>
                    {selected.code} · {selected.status} · Complaints in 30 days:{' '}
                    {detail.complaintsLast30Days ?? 'Suppressed'}
                  </p>
                  {selected.status !== 'pending' && (
                    <form
                      className="stack"
                      key={selected.id + selected.status}
                      onSubmit={(event) => {
                        const values = formData(event)
                        const status = selected.status === 'active' ? 'suspended' : 'active'
                        void task.run(async () => {
                          await send('set_status', {
                            institutionId: selected.id,
                            status,
                            reason: values.reason,
                          })
                          const updated = { ...selected, status }
                          setSelected(updated)
                          setInstitutions((rows) =>
                            rows.map((entry) => (entry.id === updated.id ? updated : entry)),
                          )
                          const [summary, refreshed] = await Promise.all([
                            send<Overview>('overview'),
                            send<Detail>('institution', { institutionId: updated.id }),
                          ])
                          setOverview(summary)
                          setDetail(refreshed)
                        }, 'Institution status updated.')
                      }}
                    >
                      <Field label="Required governance reason">
                        <textarea name="reason" required maxLength={1000} />
                      </Field>
                      <Button
                        type="submit"
                        appearance={selected.status === 'active' ? 'destructive' : 'primary'}
                        disabled={task.busy}
                      >
                        {selected.status === 'active' ? 'Suspend institution' : 'Reactivate institution'}
                      </Button>
                      <Feedback {...task} />
                    </form>
                  )}
                  <h3>Verification history</h3>
                  <Records rows={detail.verification} columns={['created_at', 'action']} />
                  <h3>Governance history</h3>
                  <Records
                    rows={detail.governance}
                    columns={['created_at', 'previous_status', 'status', 'reason']}
                  />
                  <h3>Security events</h3>
                  <Records rows={detail.security} columns={['created_at', 'action']} />
                </>
              )}
            </div>
          </Panel>
          <Panel title="Platform audit history">
            <PagedRecords
              send={send}
              operation="audit"
              columns={['created_at', 'action', 'institution_id']}
            />
          </Panel>
        </>
      )}
    </div>
  )
}
