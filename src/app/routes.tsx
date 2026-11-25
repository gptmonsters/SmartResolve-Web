import { ProductionRoutes } from './productionRoutes'
import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { Heading, Panel } from '../components/ui'
import { demoRoles, isDemoRole } from '../demo/data'
import { Provider, useDemo } from '../demo/store'
import { AuthScreen, authScreens, Login, LoginSelection } from '../features/Auth'
import { CaseDirectory, CaseWorkspace, SubmitComplaint } from '../features/Complaints'
import { PlatformReviewerLogin } from '../features/PlatformReviewerLogin'
import { Dashboard } from '../features/Dashboard'
import { Audit, Management, Notifications, SettingsPage } from '../features/Management'
import { navigation, portalPath } from '../features/navigation'
import { Landing, PublicFrame, PublicInfo, Registration, Tracking } from '../features/Public'

function Portal() {
  const { role: session } = useDemo()
  const { role, page = '', id } = useParams()
  if (role === 'platform-admin') return <Navigate to="/unauthorized" replace />
  if (!isDemoRole(role)) return <Navigate to="/404" replace />
  const current = role
  if (!session) return <Navigate to={'/login/' + current} replace />
  if (session !== current) return <Navigate to="/unauthorized" replace />
  const nav = navigation[current].find((item) => item.id === page)
  if (!nav) return <Navigate to="/404" replace />
  const title = nav.title
  const key = current + '/' + page + '/' + (id ?? '')
  const management = [
    'students',
    'staff',
    'structure',
    'categories',
    'sla',
    'applications',
    'institutions',
    'appeals',
    'incidents',
    'announcements',
    'feature-flags',
  ].includes(page)
  if (id && !management && page !== 'complaints') return <Navigate to="/404" replace />
  const content =
    page === '' ? (
      <Dashboard role={current} />
    ) : page === 'reports' ? (
      <Dashboard role={current} reports />
    ) : page === 'submit' ? (
      <SubmitComplaint />
    ) : page === 'complaints' ? (
      id ? (
        <CaseWorkspace role={current} id={id} />
      ) : (
        <CaseDirectory role={current} />
      )
    ) : page === 'history' || page === 'feedback' ? (
      <CaseDirectory role={current} history={page === 'history'} feedback={page === 'feedback'} />
    ) : management ? (
      <Management module={page} role={current} title={title} id={id} />
    ) : page === 'notifications' ? (
      <Notifications role={current} />
    ) : page === 'audit' ? (
      <>
        <Heading title={title} />
        <Audit />
      </>
    ) : page === 'support' ? (
      <>
        <Heading title={title} description="Find answers about submitting and tracking complaints." />
        <Panel title="Get help with a complaint">
          <p>Use the Messages section in a complaint to ask about its progress.</p>
          <div className="button-row">
            <Link className="button" to={portalPath(current, 'complaints')}>
              My complaints
            </Link>
            <Link className="button" to="/help">
              Help Center
            </Link>
            <Link className="button primary" to="/contact">
              Contact support
            </Link>
          </div>
        </Panel>
      </>
    ) : (
      <SettingsPage role={current} page={page} title={title} />
    )
  return (
    <Shell role={current} title={title}>
      <div key={key} className="page-content">
        {content}
      </div>
    </Shell>
  )
}
const publicPage = (page: string) => (
  <PublicFrame>
    <PublicInfo key={page} page={page} />
  </PublicFrame>
)
const LocalOnboarding =
  import.meta.env.PROD || (import.meta.env.DEV && import.meta.env.MODE !== 'test' && import.meta.env.VITE_LOCAL_ONBOARDING === 'true')
    ? lazy(() => import('../features/onboarding/LocalOnboarding'))
    : null

const LocalComplaints =
  import.meta.env.PROD || (import.meta.env.DEV && import.meta.env.MODE !== 'test' && import.meta.env.VITE_LOCAL_ONBOARDING === 'true')
    ? lazy(() => import('../features/complaint-workspace/LocalComplaints'))
    : null

const LocalManagement =
  import.meta.env.PROD || (import.meta.env.DEV && import.meta.env.MODE !== 'test' && import.meta.env.VITE_LOCAL_ONBOARDING === 'true')
    ? lazy(() => import('../features/management/LocalManagement'))
    : null

const LivePlatformLogin =
  (import.meta.env.DEV
    ? import.meta.env.VITE_PLATFORM_AUTH === 'true'
    : import.meta.env.MODE !== 'test' && import.meta.env.VITE_PLATFORM_AUTH !== 'false')
    ? lazy(() => import('../features/platform-auth/LivePlatformLogin'))
    : null

export function AppRoutes() {
  const { pathname, hash, search } = useLocation()
  if (LivePlatformLogin && ((pathname === '/' && hash === '#/platform-reviewer') || pathname === '/platform-admin' ||
    /^\/platform-auth\/(activate|recovery|register|forgot-password|verify-email|mfa-setup|mfa-verify)$/.test(pathname))) {
    return <Suspense fallback={<p role="status">Loading platform sign-in…</p>}><LivePlatformLogin /></Suspense>
  }
  if (LocalManagement && /^\/portal\/institution-admin\/(reports|settings)$/.test(pathname)) {
    return <Suspense fallback={<p role="status">Loading institution management…</p>}>
      <LocalManagement key={pathname + search} settings={pathname.endsWith('/settings')} />
    </Suspense>
  }
  const complaintRoute =
    /^\/portal\/(student|officer|institution-admin)\/complaints(?:\/([a-f0-9-]{36}))?$/.exec(pathname)
  const submit = pathname === '/portal/student/submit'
  const role = complaintRoute?.[1]
  if (
    LocalComplaints &&
    (submit || role === 'student' || role === 'officer' || role === 'institution-admin')
  ) {
    return (
      <Suspense fallback={<p role="status">Loading complaint workspace…</p>}>
        <LocalComplaints
          key={pathname + search}
          role={role === 'officer' || role === 'institution-admin' ? role : 'student'}
          complaintId={complaintRoute?.[2]}
          submit={submit}
        />
      </Suspense>
    )
  }
  const invitation = /^#\/accept-invitation\/([a-f0-9]{64})$/.exec(hash)?.[1]
  const localStage =
    pathname === '/' && invitation
      ? 'accept'
      : pathname === '/' && hash === '#/platform-reviewer'
        ? 'review'
        : pathname === '/register'
          ? 'register'
          : pathname === '/application-status'
            ? 'track'
            : pathname === '/auth/callback'
              ? 'callback'
              : pathname === '/auth/reset-password'
                ? 'reset'
                : pathname === '/onboarding/workspace'
                  ? 'workspace'
                  : /^\/login\/(student|officer|institution-admin)$/.test(pathname)
                    ? 'login'
                    : null
  if (LocalOnboarding && localStage) {
    return (
      <Suspense fallback={<p role="status">Loading onboarding…</p>}>
        <LocalOnboarding key={pathname + hash} stage={localStage} invitation={invitation} />
      </Suspense>
    )
  }
  if (import.meta.env.PROD) return <ProductionRoutes />
  if (pathname === '/' && hash === '#/platform-reviewer') return <PlatformReviewerLogin />

  return (
    <Provider>
      <Routes>
        <Route
          path="/"
          element={
            <PublicFrame>
              <Landing />
            </PublicFrame>
          }
        />
        <Route
          path="/register"
          element={
            <PublicFrame>
              <Registration />
            </PublicFrame>
          }
        />
        <Route
          path="/application-status"
          element={
            <PublicFrame>
              <Tracking />
            </PublicFrame>
          }
        />
        <Route
          path="/login"
          element={
            <PublicFrame>
              <LoginSelection />
            </PublicFrame>
          }
        />
        {demoRoles.map((role) => (
          <Route
            key={role}
            path={'/login/' + role}
            element={
              <PublicFrame>
                <Login key={role} role={role} />
              </PublicFrame>
            }
          />
        ))}
        {(Object.keys(authScreens) as (keyof typeof authScreens)[]).map((page) => (
          <Route
            key={page}
            path={'/auth/' + page}
            element={
              <PublicFrame>
                <AuthScreen key={page} page={page} />
              </PublicFrame>
            }
          />
        ))}
        {['about', 'contact', 'help', 'privacy', 'terms', 'unauthorized', 'unavailable', '404'].map(
          (page) => (
            <Route key={page} path={'/' + page} element={publicPage(page)} />
          ),
        )}
        <Route path="/portal/:role/:page?/:id?" element={<Portal />} />
        <Route path="*" element={publicPage('404')} />
      </Routes>
    </Provider>
  )
}
