import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Building2,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Clock3,
  FilePlus2,
  Layers3,
  ShieldCheck,
} from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { ActionLink, Badge, Empty, Heading, Panel } from '../components/ui'
import { date, isOpen, people, roleCases, roleNames, shortDate, type Role } from '../demo/data'
import { useDemo } from '../demo/store'
import { portalPath } from './navigation'

const ComplaintChart = lazy(() => import('../components/ComplaintChart'))

export function Dashboard({ role, reports = false }: { role: Role; reports?: boolean }) {
  const { data, notify } = useDemo()
  const [range, setRange] = useState(7)
  const platform = role === 'platform-admin'
  const admin = role === 'institution-admin'
  const all = roleCases(data.complaints, role)
  const count = (status: string) => all.filter((c) => c.status === status).length
  const overdue = all.filter((c) => isOpen(c) && c.due < date()).length
  const urgent = all.filter((c) => isOpen(c) && c.priority === 'Urgent').length
  const closed = all.filter((c) => !isOpen(c))
  const ratings = all.filter((c) => c.rating)
  const stats = platform
    ? [
        { label: 'Total institutions', value: data.records.institutions.length, icon: Building2 },
        {
          label: 'Pending applications',
          value: data.records.applications.filter((r) =>
            ['Pending review', 'Evidence requested'].includes(r.status),
          ).length,
          icon: Clock3,
        },
        {
          label: 'Approved institutions',
          value: data.records.institutions.filter((r) => r.status === 'Approved').length,
          icon: ShieldCheck,
        },
        {
          label: 'Suspended institutions',
          value: data.records.institutions.filter((r) => r.status === 'Suspended').length,
          icon: CircleAlert,
        },
      ]
    : [
        {
          label: role === 'officer' ? 'Assigned complaints' : 'Total complaints',
          value: all.length,
          icon: ClipboardList,
        },
        {
          label: admin ? 'Pending review' : role === 'officer' ? 'Pending actions' : 'Pending complaints',
          value: admin
            ? count('Pending review')
            : role === 'officer'
              ? count('Assigned')
              : count('New') + count('Pending review') + count('Assigned'),
          icon: Clock3,
        },
        { label: 'In progress', value: count('In progress'), icon: Activity },
        {
          label: admin
            ? 'Awaiting closure'
            : role === 'officer'
              ? 'Resolved submissions'
              : 'Resolved complaints',
          value: admin
            ? count('Awaiting closure')
            : role === 'officer'
              ? closed.length + count('Awaiting closure')
              : count('Resolved'),
          icon: CheckCircle2,
        },
        ...(role === 'student'
          ? [{ label: 'Closed complaints', value: count('Closed'), icon: ShieldCheck }]
          : [
              { label: 'Urgent complaints', value: urgent, icon: CircleAlert },
              {
                label: role === 'officer' ? 'SLA warnings' : 'Overdue complaints',
                value: overdue,
                icon: Clock3,
              },
            ]),
        ...(admin
          ? [
              { label: 'New complaints', value: count('New'), icon: FilePlus2 },
              { label: 'Assigned complaints', value: count('Assigned'), icon: Layers3 },
              { label: 'Reopening requests', value: count('Reopening requested'), icon: ArrowUpRight },
            ]
          : []),
      ]
  const filtered = all.filter((c) => c.created.slice(0, 10) >= date(1 - range).slice(0, 10))
  const series = Array.from({ length: range }, (_, index) => {
    const at = date(index - range + 1)
    return {
      day: shortDate(at),
      count: platform
        ? data.records.institutions.filter(
            (record) => record.created && record.created.slice(0, 10) <= at.slice(0, 10),
          ).length
        : filtered.filter((c) => c.created.slice(0, 10) === at.slice(0, 10)).length,
    }
  })
  const distribution = [...new Set(filtered.map((c) => (reports ? c.category : c.status)))].map((name) => ({
    name,
    value: filtered.filter((c) => (reports ? c.category : c.status) === name).length,
  }))
  const platformDistribution = [...new Set(data.records.institutions.map((r) => r.status))].map((name) => ({
    name,
    value: data.records.institutions.filter((r) => r.status === name).length,
  }))
  const exportCsv = () => {
    const rows = platform
      ? [['Status', 'Institutions'], ...platformDistribution.map((item) => [item.name, item.value])]
      : [['Category', 'Complaints'], ...distribution.map((item) => [item.name, item.value])]
    const url = URL.createObjectURL(
      new Blob(
        [
          rows
            .map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(','))
            .join('\n'),
        ],
        { type: 'text/csv' },
      ),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'smartresolve-demo-report.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    notify('Demo CSV exported.')
  }
  return (
    <>
      <Heading
        title={reports ? (platform ? 'Aggregate analytics' : 'Reports and analytics') : 'Overview'}
        description={
          reports ? 'Explore metrics calculated from the local demo records.' : roleNames[role] + ' workspace'
        }
      >
        {reports ? (
          <button className="button" onClick={exportCsv}>
            <ArrowDownRight size={17} /> Export CSV
          </button>
        ) : role === 'student' ? (
          <Link className="button primary" to={portalPath(role, 'submit')}>
            <FilePlus2 size={17} /> Submit complaint
          </Link>
        ) : (
          <Link className="button primary" to={portalPath(role, platform ? 'applications' : 'complaints')}>
            {platform ? 'Review applications' : 'View complaints'}
          </Link>
        )}
      </Heading>
      {!reports && (
        <section className="welcome">
          <div>
            <span className="welcome-label">
              <span /> {platform ? 'Platform administration' : 'Northbridge University'}
            </span>
            <h2>Welcome back, {people[role].split(' ')[0]}.</h2>
            <p>
              {platform
                ? 'Monitor institution applications, platform activity, and operational health.'
                : role === 'student'
                  ? 'Track your complaints, follow updates, and get the support you need.'
                  : 'Review your workload and keep complaints moving toward resolution.'}
            </p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <ShieldCheck size={64} />
          </div>
        </section>
      )}
      <div className="stat-grid">
        {stats.map(({ label, value, icon: Icon }) => (
          <article className="stat" key={label}>
            <div>
              <span>{label}</span>
              <span className="stat-icon">
                <Icon size={18} />
              </span>
            </div>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <div className="content-grid dashboard-grid">
        <Panel
          title={platform ? 'Institution growth' : 'Complaint activity'}
          action={
            <select aria-label="Reporting period" value={range} onChange={(e) => setRange(+e.target.value)}>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          }
        >
          <p className="muted">
            {platform
              ? 'Institutions added to the directory over time'
              : 'New submissions in the selected period'}
          </p>
          <Suspense
            fallback={
              <div className="chart chart-loading" role="status">
                Loading activity chart…
              </div>
            }
          >
            <ComplaintChart series={series} label={platform ? 'Institutions' : 'Complaints'} />
          </Suspense>
        </Panel>
        <Panel
          title={
            platform
              ? 'Security alerts'
              : reports
                ? 'Category distribution'
                : role === 'officer'
                  ? 'Workload overview'
                  : 'Status overview'
          }
        >
          {platform ? (
            <div className="row-list">
              {data.records.security.map((r) => (
                <Link key={r.id} to={portalPath(role, 'security')}>
                  <span>
                    <strong>{r.name}</strong>
                    <small>{r.detail}</small>
                  </span>
                  <Badge>{r.status}</Badge>
                </Link>
              ))}
            </div>
          ) : (
            <Distribution values={distribution} total={filtered.length} />
          )}
        </Panel>
        <Panel
          title={
            platform
              ? 'Recent administrative activity'
              : role === 'officer'
                ? 'Recent assignments'
                : 'Recent complaints'
          }
          action={
            <ActionLink appearance="ghost" to={portalPath(role, platform ? 'applications' : 'complaints')}>
              View all
            </ActionLink>
          }
        >
          {platform ? (
            <div className="row-list">
              {(data.records['platform-audit'] ?? []).slice(0, 3).map((r) => (
                <p key={r.id}>
                  <strong>{r.name}</strong>
                  <span>{r.detail}</span>
                </p>
              ))}
              {data.records.applications.slice(0, 3).map((r) => (
                <Link key={r.id} to={portalPath(role, 'applications/' + r.id)}>
                  <span>
                    <strong>{r.name}</strong>
                    <small>{r.detail}</small>
                  </span>
                  <Badge>{r.status}</Badge>
                </Link>
              ))}
            </div>
          ) : all.length ? (
            <table aria-label="Recent complaints">
              <thead>
                <tr>
                  <th scope="col">Complaint</th>
                  <th scope="col">Status</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {[...all]
                  .sort((a, b) => b.updated.localeCompare(a.updated))
                  .slice(0, 4)
                  .map((c) => (
                    <tr key={c.id}>
                      <td data-label="Complaint">
                        <Link className="record-link" to={portalPath(role, 'complaints/' + c.id)}>
                          <strong>{c.title}</strong>
                          <small>{c.id}</small>
                        </Link>
                      </td>
                      <td data-label="Status">
                        <Badge>{c.status}</Badge>
                      </td>
                      <td data-label="Updated">{shortDate(c.updated)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <Empty title="No complaints yet" message="New complaint activity will appear here." />
          )}
        </Panel>
        <Panel
          title={
            platform
              ? 'Operational health'
              : admin || reports
                ? 'Service performance'
                : 'Recent notifications'
          }
        >
          {platform ? (
            <div className="row-list">
              {data.records.incidents.map((r) => (
                <Link key={r.id} to={portalPath(role, 'incidents')}>
                  <strong>{r.name}</strong>
                  <Badge>{r.status}</Badge>
                </Link>
              ))}
            </div>
          ) : admin || reports ? (
            <dl className="details">
              <div>
                <dt>Average resolution time</dt>
                <dd>
                  {closed.length
                    ? (
                        closed.reduce(
                          (sum, c) =>
                            sum + (Date.parse(c.closedAt || c.updated) - Date.parse(c.created)) / 86400000,
                          0,
                        ) / closed.length
                      ).toFixed(1) + ' days'
                    : 'No resolved cases'}
                </dd>
              </div>
              <div>
                <dt>Student satisfaction</dt>
                <dd>
                  {ratings.length
                    ? (ratings.reduce((sum, c) => sum + c.rating, 0) / ratings.length).toFixed(1) + '/5'
                    : 'No ratings yet'}
                </dd>
              </div>
              <div>
                <dt>SLA compliance</dt>
                <dd>
                  {closed.length
                    ? Math.round(
                        (closed.filter((c) => (c.closedAt || c.updated) <= c.due).length / closed.length) *
                          100,
                      ) + '%'
                    : 'No resolved cases'}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="row-list">
              {all.slice(0, 3).map((c) => (
                <Link key={c.id} to={portalPath(role, 'complaints/' + c.id)}>
                  <Bell size={16} />
                  <span>
                    <strong>{c.status}</strong>
                    <small>{c.title}</small>
                  </span>
                </Link>
              ))}
              {!all.length && <Empty title="You are up to date" message="Case updates will appear here." />}
            </div>
          )}
        </Panel>
        {admin && !reports && (
          <Panel title="Quick actions">
            <div className="button-row">
              <Link className="button" to={portalPath(role, 'students')}>
                Manage students
              </Link>
              <Link className="button" to={portalPath(role, 'staff')}>
                Manage staff
              </Link>
              <Link className="button" to={portalPath(role, 'reports')}>
                View reports
              </Link>
            </div>
          </Panel>
        )}
        {platform && reports && (
          <Panel title="Verification status">
            <Distribution values={platformDistribution} total={data.records.institutions.length} />
          </Panel>
        )}
        {admin && (
          <Panel title={reports ? 'Officer performance' : 'Category distribution'}>
            {reports ? (
              <div className="row-list">
                {data.records.staff
                  .filter((record) => record.detail === 'Officer')
                  .map((officer) => (
                    <p key={officer.id}>
                      <strong>{officer.name}</strong>
                      <span>
                        {filtered.filter((c) => c.officer === officer.name && !isOpen(c)).length} resolved ·{' '}
                        {filtered.filter((c) => c.officer === officer.name && isOpen(c)).length} open
                      </span>
                    </p>
                  ))}
              </div>
            ) : (
              <Distribution
                values={[...new Set(filtered.map((c) => c.category))].map((name) => ({
                  name,
                  value: filtered.filter((c) => c.category === name).length,
                }))}
                total={filtered.length}
              />
            )}
          </Panel>
        )}
        {admin && reports && (
          <Panel title="Resolution and reopening trends">
            <div className="row-list">
              {Array.from({ length: Math.min(range, 7) }, (_, index) => {
                const at = date(-index)
                const day = at.slice(0, 10)
                const resolved = all.filter(
                  (c) => (c.closedAt || (!isOpen(c) ? c.updated : '')).slice(0, 10) === day,
                ).length
                const reopened = all
                  .flatMap((c) => c.entries)
                  .filter(
                    (e) => e.text.startsWith('Student requested reopening') && e.at.slice(0, 10) === day,
                  ).length
                return (
                  <p key={day}>
                    <strong>{shortDate(at)}</strong>
                    <span>
                      {resolved} resolved · {reopened} reopening requests
                    </span>
                  </p>
                )
              })}
            </div>
          </Panel>
        )}
      </div>
    </>
  )
}
function Distribution({ values, total }: { values: { name: string; value: number }[]; total: number }) {
  return values.length ? (
    <div className="distribution">
      {values.map((item) => (
        <div key={item.name}>
          <div>
            <span>{item.name}</span>
            <strong>{item.value}</strong>
          </div>
          <progress aria-label={item.name} value={item.value} max={total || 1} />
        </div>
      ))}
    </div>
  ) : (
    <Empty message="There are no records in this period." />
  )
}
