// @vitest-environment jsdom
import { ProductionRoutes } from '../src/app/productionRoutes'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/app/routes'
import { authScreens } from '../src/features/Auth'
import { navigation, portalPath } from '../src/features/navigation'
import { demoRoles, type Role } from '../src/demo/data'

function open(path: string, role?: Role) {
  if (role) sessionStorage.setItem('smartresolve-role', role)
  return render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}
const heading = (name: string) => screen.getByRole('heading', { level: 1, name })
const click = (name: string) => userEvent.click(screen.getByRole('button', { name, exact: true }))
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
describe('route inventory', () => {
  it.each([
    ['/', 'Give every concern a clear path to resolution.'],
    ['/register', 'Register your institution'],
    ['/application-status', 'Track an institution application'],
    ['/login', 'Choose a workspace'],
    ['/about', 'About SmartResolve'],
    ['/contact', 'Contact and support'],
    ['/help', 'Help Center'],
    ['/privacy', 'Privacy policy'],
    ['/terms', 'Terms of service'],
    ['/unauthorized', 'Unauthorized access'],
    ['/unavailable', 'Service unavailable'],
    ['/404', 'Page not found'],
    ['/missing', 'Page not found'],
    ['/login/student', 'Student sign-in'],
    ['/login/officer', 'Officer sign-in'],
    ['/login/institution-admin', 'Institution Admin sign-in'],
    ['/platform/sign-in', 'Page not found'],
    ['/#/platform-reviewer', 'Platform Super Admin sign-in'],
    ...Object.entries(authScreens).map(([path, [title]]) => ['/auth/' + path, title]),
  ])('renders %s', (path, title) => {
    open(path)
    expect(heading(title)).toBeTruthy()
  })

  it.each(
    demoRoles.flatMap((role) =>
      navigation[role].map((page) => ({
        role,
        path: portalPath(role, page.id),
        title:
          page.title === 'Submit complaint'
            ? 'Submit a complaint'
            : page.title === 'Staff and permissions'
              ? 'Staff and permissions'
              : page.title,
      })),
    ),
  )('renders $path', ({ role, path, title }) => {
    open(path, role)
    expect(heading(title)).toBeTruthy()
    const links = within(screen.getByRole('navigation', { name: 'Workspace' })).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      navigation[role].map((page) => portalPath(role, page.id)),
    )
  })
  it.each([undefined, 'student', 'platform-admin'] as const)(
    'blocks all platform paths with demo session %s',
    async (role) => {
      for (const path of [
        '/portal/platform-admin',
        '/portal/platform-admin/applications',
        '/portal/platform-admin/applications/applications-1',
      ]) {
        open(path, role)
        expect(await screen.findByRole('heading', { name: 'Unauthorized access' })).toBeTruthy()
        cleanup()
      }
    },
  )
  it('keeps platform sign-in out of public links and the demo role menu', async () => {
    open('/login')
    expect(screen.getAllByRole('link', { name: /open sign-in/i })).toHaveLength(3)
    expect(screen.queryByRole('link', { name: /platform|reviewer/i })).toBeNull()
    cleanup()
    open('/portal/student', 'student')
    await click('Demo Mode')
    expect(screen.getAllByRole('menuitem')).toHaveLength(3)
    expect(screen.queryByRole('menuitem', { name: /platform/i })).toBeNull()
  })
  it('previews credentials and MFA without creating a session', async () => {
    open('/#/platform-reviewer')
    await click('Continue to MFA')
    expect(screen.getByRole('alert').textContent).toMatch(/valid sample email/)
    await userEvent.type(screen.getByLabelText('Email'), 'reviewer@example.test')
    await click('Continue to MFA')
    expect(screen.getByRole('alert').textContent).toMatch(/sample password/)
    const password = screen.getByLabelText('Password', { exact: true })
    await userEvent.type(password, 'sample-value')
    await click('Show password')
    expect(password.getAttribute('type')).toBe('text')
    await click('Hide password')
    expect(password.getAttribute('type')).toBe('password')
    await click('Continue to MFA')
    expect(screen.queryByLabelText('Password', { exact: true })).toBeNull()
    await click('Preview MFA verification')
    expect(screen.getByRole('alert').textContent).toMatch(/six-digit/)
    await userEvent.type(screen.getByLabelText('Verification code'), '123456')
    await click('Preview MFA verification')
    expect(screen.getByRole('status').textContent).toMatch(/Access is unavailable/)
    expect(sessionStorage.getItem('smartresolve-role')).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Workspace' })).toBeNull()
  })
  it('keeps confidential identities outside officer detail views', () => {
    open('/portal/officer/complaints/SR-1037', 'officer')
    expect(screen.getByText('Identity withheld')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve closure' })).toBeNull()
    expect(screen.queryByText('Amara Okafor')).toBeNull()
  })
})
describe('local interactions', () => {
  it('sorts, filters, and paginates complaint records', async () => {
    open('/portal/institution-admin/complaints', 'institution-admin')
    expect(screen.getByText('1–6 of 12')).toBeTruthy()
    await click('Next page')
    expect(screen.getByText('7–12 of 12')).toBeTruthy()
    await click('Complaint')
    expect(screen.getByText('1–6 of 12')).toBeTruthy()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filter by priority' }), 'Urgent')
    expect(screen.getByText('1–3 of 3')).toBeTruthy()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search records' }), 'classroom')
    expect(screen.getByText('No records found')).toBeTruthy()
  })
  it('preserves a submitted complaint across role switching, assignment, resolution, and closure', async () => {
    open('/portal/student/submit', 'student')
    await click('Continue')
    expect(screen.getByRole('heading', { level: 2, name: 'Category' })).toBeTruthy()
    await userEvent.selectOptions(screen.getByLabelText('Complaint category'), 'Campus facilities')
    await click('Continue')
    fireEvent.change(screen.getByLabelText('Complaint title'), {
      target: { value: 'Test study room lights' },
    })
    fireEvent.change(screen.getByLabelText('What happened?'), {
      target: { value: 'The study room lights need to be repaired.' },
    })
    await click('Continue')
    await userEvent.selectOptions(screen.getByLabelText('Organizational unit'), 'Computer Science')
    await click('Continue')
    await click('Continue')
    await click('Continue')
    await click('Continue')
    await userEvent.click(screen.getByRole('checkbox'))
    await click('Submit demo complaint')
    expect(heading('Test study room lights')).toBeTruthy()

    async function switchRole(role: string) {
      await click('Demo Mode')
      await userEvent.click(screen.getByRole('menuitem', { name: role }))
    }
    async function openCase(label: string) {
      const nav = screen.getByRole('navigation', { name: 'Workspace' })
      await userEvent.click(within(nav).getByRole('link', { name: label }))
      await userEvent.click(screen.getByRole('link', { name: /Test study room lights/ }))
    }
    async function saveAction(label: string, details: string) {
      await click(label)
      const dialog = screen.getByRole('dialog', { name: label })
      fireEvent.change(within(dialog).getByLabelText('Details'), { target: { value: details } })
      await userEvent.click(within(dialog).getByRole('button', { name: label }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await switchRole('Institution Admin')
    await openCase('Complaint management')
    await click('Assign officer')
    await userEvent.selectOptions(screen.getByLabelText('Officer'), 'Daniel Bello')
    await click('Save assignment')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Assigned to Daniel Bello')).toBeTruthy()

    await switchRole('Officer')
    await openCase('Assigned complaints')
    await click('Start work')
    expect(screen.queryByRole('button', { name: 'Approve closure' })).toBeNull()
    await saveAction('Submit resolution', 'Replaced the lighting fixtures.')
    expect(screen.getAllByText('Awaiting closure').length).toBeGreaterThan(0)

    await switchRole('Institution Admin')
    await openCase('Complaint management')
    await saveAction('Approve closure', 'Verified the repairs.')
    expect(screen.getByText('Closure approved: Verified the repairs.')).toBeTruthy()
  }, 15000)
  it('switches and persists the workspace theme', async () => {
    open('/login')
    await click('Theme')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('smartresolve-theme')).toBe('dark')
  })
})

it('registers an institution and tracks the reference', async () => {
  open('/register')
  const fill = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fill('Institution name', 'Oakstream University')
  await click('Continue')
  await userEvent.selectOptions(screen.getByLabelText('Institution type'), 'University')
  fill('City or region', 'Kaduna')
  await click('Continue')
  fill('Representative full name', 'Cora James')
  fill('Representative work email', 'cora@example.test')
  await click('Continue')
  fill('Verification reference or evidence description', 'Sample institutional registration certificate')
  await click('Continue')
  await click('Continue')
  await userEvent.click(screen.getByRole('checkbox'))
  await click('Submit demo application')
  await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Track application' }))
  expect(screen.getByText('Oakstream University')).toBeTruthy()
  expect(screen.getByText('Pending review')).toBeTruthy()
})

it('finds a role-scoped complaint in global search and opens its detail', async () => {
  open('/portal/student', 'student')
  await click('Search workspace')
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Search workspace pages and complaints' }),
    'library access',
  )
  await userEvent.click(screen.getByRole('link', { name: /SR-1042/ }))
  expect(heading('Library access after evening lectures')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each([
  ['Find your institution', 'Institution code', 'primary'],
  ['Register an institution', 'Register your institution', 'outline'],
])('styles and opens the workspace action %s', async (label, title, appearance) => {
  open('/login')
  const action = within(screen.getByRole('main')).getByRole('link', { name: label, exact: true })
  expect(action.classList.contains('button')).toBe(true)
  expect(action.classList.contains(appearance)).toBe(true)
  action.focus()
  await userEvent.keyboard('{Enter}')
  expect(heading(title)).toBeTruthy()
})

it('cancels a destructive action without changing the record', async () => {
  open('/portal/institution-admin/students/students-1', 'institution-admin')
  const action = screen.getByRole('button', { name: 'Mark as suspended' })
  expect(action.classList.contains('destructive')).toBe(true)
  await userEvent.click(action)
  const dialog = screen.getByRole('dialog', { name: 'Mark as suspended' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Mark as suspended' })).toBeTruthy()
})

describe('production workspace selection', () => {
  it('offers only live institution roles, registration and tracking', () => {
    sessionStorage.setItem('smartresolve-role', 'institution-admin')
    render(<MemoryRouter initialEntries={['/login']}><ProductionRoutes /></MemoryRouter>)
    expect(heading('Choose a workspace')).toBeTruthy()
    for (const [label, path] of [
      ['Sign in as Student', '/login/student'],
      ['Sign in as Officer', '/login/officer'],
      ['Sign in as Institution Admin', '/login/institution-admin'],
      ['Register an Institution', '/register'],
    ]) {
      expect(screen.getByRole('link', { name: label }).getAttribute('href')).toBe(path)
    }
    expect(screen.queryByText(/demo mode|platform super admin/i)).toBeNull()
  })
})
