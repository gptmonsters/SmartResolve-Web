export const roles = ['student', 'officer', 'institution-admin', 'platform-admin'] as const
export type Role = (typeof roles)[number]
export const demoRoles = ['student', 'officer', 'institution-admin'] as const satisfies readonly Role[]
export type DemoRole = (typeof demoRoles)[number]
export function isDemoRole(value: unknown): value is DemoRole {
  return demoRoles.some((role) => role === value)
}
export const roleNames = {
  student: 'Student',
  officer: 'Officer',
  'institution-admin': 'Institution Admin',
  'platform-admin': 'Platform Super Admin',
}
export const demoInstitution = 'NBU'
export const people = {
  student: 'Amara Okafor',
  officer: 'Daniel Bello',
  'institution-admin': 'Ifeoma Musa',
  'platform-admin': 'Aisha Cole',
}
export const categories = [
  'Academic services',
  'Campus facilities',
  'Student welfare',
  'Fees and payments',
  'Safety and conduct',
]
export const priorities = ['Low', 'Normal', 'High', 'Urgent']
export const statuses = [
  'New',
  'Pending review',
  'Assigned',
  'In progress',
  'Awaiting closure',
  'Resolved',
  'Closed',
  'Reopening requested',
] as const
export type Status = (typeof statuses)[number]
export type Entry = { at: string; text: string; kind: 'activity' | 'message' | 'note' }
export type Complaint = {
  id: string
  title: string
  description: string
  category: string
  unit: string
  priority: string
  status: Status
  institution: string
  student: string
  officer: string
  confidential: boolean
  created: string
  updated: string
  due: string
  attachments: string[]
  closedAt?: string
  entries: Entry[]
  resolution: string
  rating: number
}
export type RecordItem = { id: string; name: string; detail: string; status: string; created?: string }
export type DemoData = {
  complaints: Complaint[]
  records: Record<string, RecordItem[]>
  read: string[]
  settings: Record<string, string>
}
const day = 86400000
export const date = (offset = 0) => new Date(Date.now() + offset * day).toISOString()
const subjects = [
  'Library access after evening lectures',
  'Incorrect course registration fee',
  'Water outage in Cedar Hall',
  'Missing assessment result',
  'Accessibility at the science building',
  'Concerns about classroom conduct',
  'Delay in transcript processing',
  'Wi-Fi outage in the library',
  'Request for cafeteria accommodation',
  'Broken lighting near the east gate',
  'Duplicate laboratory fee',
  'Timetable clash for first-year students',
]
export function seed(): DemoData {
  const records: Record<string, RecordItem[]> = {}
  const add = (key: string, values: [string, string, string][]) => {
    records[key] = values.map(([name, detail, status], i) => ({
      id: key + '-' + (i + 1),
      name,
      detail,
      status,
      created: date(-Math.max(1, (i + 1) * 5)),
    }))
  }
  add('students', [
    ['Amara Okafor', 'NU/2025/0142', 'Active'],
    ['Tomi Adeyemi', 'NU/2025/0186', 'Pending activation'],
    ['Nora Ameh', 'NU/2024/0113', 'Active'],
  ])
  add('staff', [
    ['Daniel Bello', 'Officer', 'Active'],
    ['Ifeoma Musa', 'Institution Admin', 'Active'],
    ['Tari Yusuf', 'Officer', 'Invited'],
  ])
  add('structure', [
    ['Faculty of Science', 'Faculty', 'Active'],
    ['Computer Science', 'Department', 'Active'],
    ['Information Technology', 'Programme', 'Active'],
    ['200 Level', 'Level', 'Active'],
    ['Northbridge Academy', 'School', 'Active'],
    ['Senior Section', 'Section', 'Active'],
    ['Year 12', 'Class', 'Active'],
  ])
  add(
    'categories',
    categories.map((name, i) => [name, i === 4 ? 'Sensitive' : 'Standard', 'Active']),
  )
  add('sla', [
    ['Standard complaints', '24h response / 72h resolution', 'Active'],
    ['Urgent complaints', '4h response / 24h resolution', 'Active'],
    ['Escalate to administrator', 'On resolution deadline', 'Active'],
  ])
  add('applications', [
    ['Crestfield Polytechnic', 'Polytechnic · Kaduna', 'Pending review'],
    ['Greenbank College', 'College · Abuja', 'Evidence requested'],
  ])
  add('institutions', [
    ['Northbridge University', 'NBU · University', 'Approved'],
    ['Meridian Academy', 'MRA · Secondary school', 'Approved'],
    ['Eastmere Institute', 'EMI · College', 'Suspended'],
  ])
  add('appeals', [
    ['Eastmere Institute', 'Request for reconsideration of verification status', 'Pending review'],
  ])
  add('security', [
    ['New sign-in challenge', 'Platform administrator · Demo MFA', 'Reviewed'],
    ['Repeated login attempts', 'Fictional account · Demo security event', 'Open'],
  ])
  add('incidents', [
    ['Demo status page', 'Interface available', 'Operational'],
    ['Notification delivery', 'Hosting and delivery require a backend', 'Unavailable'],
  ])
  add('announcements', [
    ['Scheduled maintenance notice', 'Example announcement for institution administrators', 'Draft'],
  ])
  add('feature-flags', [
    ['Confidential submissions', 'Institution complaint intake', 'Active'],
    ['SLA escalation display', 'Institution administration', 'Active'],
  ])
  return {
    records,
    read: [],
    settings: {},
    complaints: subjects.map((title, i) => ({
      id: 'SR-' + (1042 - i),
      institution: demoInstitution,
      title,
      description:
        'I would appreciate an update on this issue and advice on the next steps. It has affected my ability to use the service this week.',
      category: categories[i % categories.length],
      unit: 'Computer Science',
      priority: priorities[i % priorities.length],
      status: statuses[i % statuses.length],
      student: i % 4 === 3 ? 'Nora Ameh' : 'Amara Okafor',
      officer: i < 2 ? '' : 'Daniel Bello',
      confidential: i === 5,
      created: date(-i - 1),
      updated: date(-i),
      due: date((i % 5) - 2),
      attachments: [],
      entries: [{ at: date(-i - 1), text: 'Complaint submitted', kind: 'activity' }],
      closedAt: i % 8 === 5 || i % 8 === 6 ? date(-i) : undefined,
      resolution:
        i % 8 >= 5 ? 'The relevant team reviewed the issue and confirmed the corrective action.' : '',
      rating: i === 6 ? 5 : 0,
    })),
  }
}
export const roleCases = (all: Complaint[], role: Role) =>
  all.filter(
    (c) =>
      (c.institution ?? demoInstitution) === demoInstitution &&
      (role === 'student'
        ? c.student === people.student
        : role === 'officer'
          ? c.officer === people.officer
          : role === 'institution-admin'),
  )
export const isOpen = (c: Complaint) => c.status !== 'Resolved' && c.status !== 'Closed'
export const shortDate = (value: string) =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(value))
