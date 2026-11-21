import {
  ArrowUpRight,
  BellRing,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  GraduationCap,
  Layers3,
  LockKeyhole,
  MessagesSquare,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ThemeControl } from '../components/Shell'
import { ActionLink, Badge, Empty, Field, Heading, Logo, Panel, Upload } from '../components/ui'
import { useDemo } from '../demo/store'
import { StepProgress } from './Complaints'

const links = [
  ['About', '/about'],
  ['Help Center', '/help'],
  ['Contact', '/contact'],
]
export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <div className="public">
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header className="public-header">
        <div className="public-shell">
          <Logo />
          <nav aria-label="Public navigation">
            {links.map(([text, path]) => (
              <Link key={path} to={path}>
                {text}
              </Link>
            ))}
          </nav>
          <div className="button-row">
            <ThemeControl />
            <Link className="button" to="/login">
              Sign in
            </Link>
            <Link className="button primary public-register" to="/register">
              Register institution
            </Link>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="public-footer">
        <div className="public-shell">
          <div>
            <Logo />
            <p>Complaint and issue management for education.</p>
          </div>
          <nav aria-label="Footer">
            {[
              ...links,
              ['Track application', '/application-status'],
              ['Privacy draft', '/privacy'],
              ['Terms draft', '/terms'],
            ].map(([text, path]) => (
              <Link key={path} to={path}>
                {text}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  )
}
const features = [
  [
    ClipboardCheck,
    'Structured complaint intake',
    'Give students a guided way to report an issue and include the context their institution needs.',
  ],
  [
    Workflow,
    'Clear ownership',
    'Route complaints to an officer, track progress, and capture approval before closure.',
  ],
  [
    LockKeyhole,
    'Confidential reporting',
    'Offer a confidential submission option and limit identity visibility by role.',
  ],
  [
    Gauge,
    'Service deadlines',
    'Make response targets, overdue cases, and escalation rules visible to the teams responsible.',
  ],
  [
    BellRing,
    'Progress updates',
    'Keep students informed with status changes, case messages, and resolution details.',
  ],
  [
    Layers3,
    'Institution-level reporting',
    'Explore volume, categories, satisfaction, and service performance from one workspace.',
  ],
] as const
const faqs = [
  [
    'Who can use SmartResolve?',
    'The platform is designed for universities, polytechnics, colleges, and schools. Institutions apply for verification before onboarding students and staff.',
  ],
  [
    'How does confidential reporting work?',
    'Students can select confidential submission. In the demo, the assigned officer sees the case with the student identity withheld.',
  ],
  [
    'Can students follow a complaint after submitting?',
    'Yes. The student portal provides a tracking ID, case timeline, messages, and resolution information.',
  ],
  [
    'Can I try the platform without an account?',
    'Yes. Demo Mode lets you explore the four roles with fictional data saved inside this browser.',
  ],
] as const
export function Landing() {
  return (
    <>
      <section className="hero">
        <div className="public-shell hero-grid">
          <div>
            <span className="hero-tag">
              <ShieldCheck size={15} /> School complaint and issue management
            </span>
            <h1>
              Give every concern <em>a clear path to resolution.</em>
            </h1>
            <p>
              SmartResolve gives students a place to raise concerns and gives institutions a clear workflow to
              review, assign, and resolve them.
            </p>
            <div className="button-row">
              <Link className="button primary" to="/register">
                Register your institution
              </Link>
              <Link className="button" to="/login">
                Explore the demo
              </Link>
            </div>
          </div>
          <div className="hero-visual" aria-label="Fictional SmartResolve workspace preview">
            <div className="preview-window">
              <div className="preview-bar">
                <span />
                <span />
                <span />
                <small>Northbridge University</small>
              </div>
              <div className="preview-content">
                <div className="preview-title">
                  <span className="institution-icon">
                    <Building2 size={22} />
                  </span>
                  <div>
                    <strong>Complaint workspace</strong>
                    <small>Institution overview</small>
                  </div>
                  <Badge>Demo</Badge>
                </div>
                <div className="preview-steps">
                  <div>
                    <span>
                      <ClipboardCheck size={19} />
                    </span>
                    <strong>Submitted</strong>
                    <small>Student portal</small>
                  </div>
                  <div>
                    <span>
                      <MessagesSquare size={19} />
                    </span>
                    <strong>In review</strong>
                    <small>Assigned officer</small>
                  </div>
                  <div>
                    <span>
                      <CheckCircle2 size={19} />
                    </span>
                    <strong>Resolved</strong>
                    <small>Closure approved</small>
                  </div>
                </div>
                <div className="preview-case">
                  <span>
                    <strong>Library access after evening lectures</strong>
                    <small>SR-1042 · Academic services</small>
                  </span>
                  <Badge>In progress</Badge>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="public-section public-shell">
        <div className="section-heading">
          <h2>One workflow from intake to closure</h2>
          <p>Give each role the tools it needs to move a complaint forward.</p>
        </div>
        <div className="feature-grid">
          {features.map(([Icon, title, copy]) => (
            <article className="panel feature" key={title}>
              <span className="stat-icon">
                <Icon size={22} />
              </span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="public-section tinted">
        <div className="public-shell">
          <div className="section-heading">
            <h2>How SmartResolve works</h2>
          </div>
          <div className="feature-grid">
            {[
              [
                'Raise a concern',
                'A student submits the issue, chooses a category, and receives a tracking ID.',
              ],
              [
                'Review and investigate',
                'An administrator triages the issue and an officer documents progress.',
              ],
              [
                'Resolve and follow up',
                'An administrator reviews the resolution. The student can share feedback or request reopening.',
              ],
            ].map(([title, copy]) => (
              <article className="panel" key={title}>
                <h3>{title}</h3>
                <p>{copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="public-section public-shell">
        <div className="feature-grid audience">
          <Panel title="For students">
            <GraduationCap className="accent" />
            <p>Submit an issue in one place, follow its progress, and see the institution’s response.</p>
          </Panel>
          <Panel title="For institutions">
            <Building2 className="accent" />
            <p>Assign ownership, see overdue work, and review what gets resolved across teams.</p>
          </Panel>
        </div>
      </section>
      <section className="public-section tinted">
        <div className="public-shell feature-grid audience">
          <Panel title="Designed for different institutions">
            <p>
              Universities, polytechnics, colleges, and schools can model faculties, departments, programmes,
              levels, sections, and classes.
            </p>
          </Panel>
          <Panel title="Security and confidentiality">
            <p>
              The interface demonstrates role-based access and confidential complaint handling. Demo Mode uses
              fictional records and simulated account screens.
            </p>
          </Panel>
        </div>
      </section>
      <section className="public-section public-shell faq">
        <div className="section-heading">
          <h2>Frequently asked questions</h2>
        </div>
        <Faq />
      </section>
      <section className="public-section tinted">
        <div className="public-shell support-banner">
          <div>
            <h2>Need help getting started?</h2>
            <p>Explore the Help Center or contact the SmartResolve support team.</p>
          </div>
          <Link className="button primary" to="/contact">
            Contact and support <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
    </>
  )
}
function Faq() {
  return (
    <div className="accordion">
      {faqs.map(([question, answer]) => (
        <details key={question}>
          <summary>{question}</summary>
          <p>{answer}</p>
        </details>
      ))}
    </div>
  )
}
export function PublicInfo({ page }: { page: string }) {
  const { notify, flash } = useDemo()
  const titles: Record<string, string> = {
    about: 'About SmartResolve',
    contact: 'Contact and support',
    help: 'Help Center',
    privacy: 'Privacy policy',
    terms: 'Terms of service',
    unauthorized: 'Unauthorized access',
    unavailable: 'Service unavailable',
  }
  return (
    <div className="public-shell public-section narrow">
      <Heading title={titles[page] || 'Page not found'} />
      {page === 'about' ? (
        <Panel title="A clear process for school complaints">
          <p>
            SmartResolve is designed to help students report concerns and help institutions track
            responsibility, progress, and follow-up.
          </p>
          <p>
            The demo includes student, officer, institution administration, and platform administration
            workspaces.
          </p>
          <Link className="button primary" to="/login">
            Explore the demo
          </Link>
        </Panel>
      ) : page === 'help' ? (
        <>
          <Faq />
          <div className="button-row">
            <Link className="button" to="/application-status">
              Track an application
            </Link>
            <Link className="button primary" to="/contact">
              Contact support
            </Link>
          </div>
        </>
      ) : page === 'contact' ? (
        <Panel title="Send a support request">
          <p>This form demonstrates support intake. Message delivery requires a backend.</p>
          <form
            className="stack"
            action={() =>
              notify('Demo request recorded for this session. Email delivery requires a backend.')
            }
          >
            <Field label="Name">
              <input required name="name" />
            </Field>
            <Field label="Email">
              <input required name="email" type="email" />
            </Field>
            <Field label="How can we help?">
              <textarea required name="message" />
            </Field>
            <button className="button primary">Submit demo request</button>
            {flash && <p role="status">{flash}</p>}
          </form>
        </Panel>
      ) : page === 'privacy' || page === 'terms' ? (
        <Panel title="Draft requiring review">
          <Badge>Draft</Badge>
          {page === 'privacy' ? (
            <>
              <h3>Information handled by the demo</h3>
              <p>
                Demo records and preferences are stored in this browser. Files selected for preview are kept
                in the active session. Use fictional details and sample files.
              </p>
              <h3>Topics for policy review</h3>
              <p>
                Before launch, the privacy policy needs approved descriptions of data handling, access,
                retention, and contact procedures.
              </p>
            </>
          ) : (
            <>
              <h3>Demo use</h3>
              <p>
                SmartResolve Demo Mode is provided to explore complaint and institution management workflows
                with fictional records.
              </p>
              <h3>Topics for terms review</h3>
              <p>
                Before launch, approved terms should cover eligibility, institution responsibilities, service
                availability, and account restrictions.
              </p>
            </>
          )}
        </Panel>
      ) : (
        <Panel>
          <Empty
            title={titles[page] || 'This page could not be found'}
            message={
              page === 'unauthorized'
                ? 'Choose the appropriate demo role to open this workspace.'
                : page === 'unavailable'
                  ? 'The requested service is currently unavailable.'
                  : 'Check the URL or use the navigation to find a page.'
            }
          />
          <div className="button-row">
            <Link className="button" to="/">
              Home
            </Link>
            <Link className="button primary" to="/login">
              Demo sign-in
            </Link>
          </div>
        </Panel>
      )}
    </div>
  )
}
const registrationSteps = [
  'Institution information',
  'Type and location',
  'Representative details',
  'Verification evidence',
  'Documents',
  'Review',
  'Confirmation',
]
export function Registration() {
  const { change, rememberFiles } = useDemo()
  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const [id, setId] = useState('')
  const [values, setValues] = useState({
    name: '',
    website: '',
    type: '',
    location: '',
    representative: '',
    email: '',
    evidence: '',
  })
  const input = (key: keyof typeof values, label: string, type = 'text', required = true) => (
    <Field label={label}>
      <input
        type={type}
        required={required}
        value={values[key]}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
      />
    </Field>
  )
  return (
    <div className="public-shell public-section narrow">
      <Heading
        title="Register your institution"
        description="Complete the demo application to preview the verification process."
      />
      <Panel>
        <div className="wizard">
          <StepProgress steps={registrationSteps} step={step} />
          <h2>{registrationSteps[step]}</h2>
          {step === 6 ? (
            <div className="stack">
              <CheckCircle2 className="accent" size={36} />
              <h3>Demo application submitted</h3>
              <p>
                Tracking reference <strong>{id}</strong>
              </p>
              <Link className="button primary" to={'/application-status?ref=' + id}>
                Track application
              </Link>
            </div>
          ) : (
            <form
              className="stack"
              key={step}
              onSubmit={(e) => {
                e.preventDefault()
                if (step === 5) {
                  const id = 'APP-' + crypto.randomUUID().slice(0, 8).toUpperCase()
                  setId(id)
                  rememberFiles(files, id)
                  change((d) => ({
                    ...d,
                    records: {
                      ...d.records,
                      applications: [
                        {
                          id,
                          name: values.name,
                          detail: values.type + ' · ' + values.location,
                          status: 'Pending review',
                        },
                        ...d.records.applications,
                      ],
                    },
                    settings: {
                      ...d.settings,
                      ['application-evidence-' + id]: values.evidence,
                      ['application-files-' + id]: JSON.stringify(files.map((f) => f.name)),
                      ['application-representative-' + id]: values.representative + ' · ' + values.email,
                      ['application-website-' + id]: values.website,
                    },
                  }))
                }
                setStep(step + 1)
              }}
            >
              {step === 0 && (
                <>
                  {input('name', 'Institution name')}
                  {input('website', 'Institution website', 'url', false)}
                </>
              )}
              {step === 1 && (
                <>
                  <Field label="Institution type">
                    <select
                      required
                      value={values.type}
                      onChange={(e) => setValues({ ...values, type: e.target.value })}
                    >
                      <option value="">Select institution type</option>
                      {[
                        'University',
                        'Polytechnic',
                        'College',
                        'Primary school',
                        'Secondary school',
                        'Other institution',
                      ].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </Field>
                  {input('location', 'City or region')}
                </>
              )}
              {step === 2 && (
                <>
                  {input('representative', 'Representative full name')}
                  {input('email', 'Representative work email', 'email')}
                </>
              )}
              {step === 3 && (
                <Field label="Verification reference or evidence description">
                  <textarea
                    required
                    value={values.evidence}
                    onChange={(e) => setValues({ ...values, evidence: e.target.value })}
                  />
                </Field>
              )}
              {step === 4 && (
                <>
                  <Upload files={files} onChange={setFiles} />
                  <p>
                    Files are previewed locally. Uploading documents for official review requires a backend.
                  </p>
                </>
              )}
              {step === 5 && (
                <>
                  <dl className="details">
                    {Object.entries(values).map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value || 'Not provided'}</dd>
                      </div>
                    ))}
                  </dl>
                  <p>{files.map((file) => file.name).join(', ') || 'No documents selected'}</p>
                  <label className="check">
                    <input type="checkbox" required /> I confirm these are sample details for this demo.
                  </label>
                </>
              )}
              <div className="button-row">
                <button type="button" className="button" disabled={!step} onClick={() => setStep(step - 1)}>
                  Back
                </button>
                <button className="button primary">
                  {step === 5 ? 'Submit demo application' : 'Continue'}
                </button>
              </div>
            </form>
          )}
        </div>
      </Panel>
      <ActionLink appearance="outline" to="/application-status">
        Track an existing application
      </ActionLink>
    </div>
  )
}
export function Tracking() {
  const { data } = useDemo()
  const [params] = useSearchParams()
  const initial = params.get('ref') || ''
  const [submitted, setSubmitted] = useState(initial)
  const record = data.records.applications.find((row) => row.id.toLowerCase() === submitted.toLowerCase())
  return (
    <div className="public-shell public-section narrow">
      <Heading
        title="Track an institution application"
        description="Use the reference shown when you submitted your demo application."
      />
      <Panel>
        <form className="stack" action={(form) => setSubmitted(String(form.get('ref')).trim())}>
          <Field label="Application reference">
            <input name="ref" defaultValue={initial} placeholder="e.g. applications-1" required />
          </Field>
          <button className="button primary">Check status</button>
        </form>
        {submitted &&
          (record ? (
            <div className="file-row" role="status">
              <strong>{record.name}</strong>
              <Badge>{record.status}</Badge>
            </div>
          ) : (
            <Empty title="Application not found" message="Check your tracking reference and try again." />
          ))}
      </Panel>
    </div>
  )
}
