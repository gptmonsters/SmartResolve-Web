import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ActionLink, Heading, Panel } from '../components/ui'
import { Landing, PublicFrame } from '../features/Public'

const workspaces = [
  ['Student', 'student', 'Submit complaints and check their progress.'],
  ['Officer', 'officer', 'Review assignments and manage complaint resolutions.'],
  ['Institution Admin', 'institution-admin', 'Manage your institution and review complaints.'],
]

function WorkspaceSelection() {
  return (
    <PublicFrame>
      <section className="public-shell public-section">
        <Heading title="Choose a workspace" description="Sign in with your verified email and password." />
        <div className="feature-grid">
          {workspaces.map(([label, role, description]) => (
            <Panel key={role} title={label}>
              <p>{description}</p>
              <ActionLink appearance="primary" to={'/login/' + role}>Sign in as {label}</ActionLink>
            </Panel>
          ))}
        </div>
        <div className="button-row">
          <ActionLink appearance="outline" to="/register">Register an Institution</ActionLink>
          <ActionLink appearance="outline" to="/application-status">Track an Application</ActionLink>
        </div>
      </section>
    </PublicFrame>
  )
}

function PortalEntry() {
  const { search } = useLocation()
  return <Navigate to={'/onboarding/workspace' + search} replace />
}

const information = [
  ['about', 'About SmartResolve', 'SmartResolve helps education institutions receive complaints, assign responsibility, and follow up on resolutions.'],
  ['help', 'Help Center', 'Use your institution invitation to activate your account. Contact your institution for help with your membership or complaints.'],
  ['contact', 'Contact and support', 'Contact your institution for help with your workspace. Use application tracking to check an institution registration.'],
  ['privacy', 'Privacy policy draft', 'Pending legal review. Access to complaint records depends on your institution membership and assigned permissions.'],
  ['terms', 'Terms of service draft', 'Pending legal review. Use the workspace provided by your institution and follow its reporting procedures.'],
  ['unauthorized', 'Access denied', 'Choose a workspace where you have an active membership.'],
  ['unavailable', 'Service unavailable', 'Try again in a moment.'],
]

function Information({ title, description }: { title: string; description: string }) {
  return <PublicFrame><section className="public-shell public-section narrow">
    <Heading title={title} description={description} />
    <ActionLink appearance="outline" to="/login">Choose a workspace</ActionLink>
  </section></PublicFrame>
}

export function ProductionRoutes() {
  return <Routes>
    <Route path="/" element={<PublicFrame><Landing /></PublicFrame>} />
    <Route path="/login" element={<WorkspaceSelection />} />
    <Route path="/portal/platform-admin/*" element={<Navigate to="/#/platform-reviewer" replace />} />
    <Route path="/portal/:role/*" element={<PortalEntry />} />
    {information.map(([path, title, description]) => (
      <Route key={path} path={'/' + path} element={<Information title={title} description={description} />} />
    ))}
    <Route path="*" element={<Information title="Page not found" description="Check the link or choose a workspace." />} />
  </Routes>
}
