// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import LivePlatformLogin from '../src/features/platform-auth/LivePlatformLogin'

const { recover } = vi.hoisted(() => ({ recover: vi.fn() }))
vi.mock('../src/features/platform-auth/client', async (original) => ({
  ...(await original<typeof import('../src/features/platform-auth/client')>()),
  createPlatformClient: () => ({
    auth: {
      onAuthStateChange: (callback: (event: string, session: null) => void) => {
        callback('INITIAL_SESSION', null)
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      },
      resetPasswordForEmail: recover,
    },
  }),
}))

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  recover.mockResolvedValue({ error: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('offers password visibility and has no public platform registration', async () => {
  render(<MemoryRouter><LivePlatformLogin /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Platform Super Admin sign-in' })
  expect(screen.queryByRole('link', { name: 'Register New Account' })).toBeNull()
  const password = screen.getByLabelText('Password') as HTMLInputElement
  await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
  expect(password.type).toBe('text')
})

it('offers password recovery on a separate screen', async () => {
  render(
    <MemoryRouter>
      <LivePlatformLogin />
    </MemoryRouter>,
  )
  await userEvent.click(await screen.findByRole('link', { name: 'Forgot Password' }))
  expect(screen.getByRole('heading', { name: 'Forgot Password' })).toBeTruthy()
  expect(screen.queryByLabelText('Password')).toBeNull()
  await userEvent.type(screen.getByLabelText('Recovery email'), 'synthetic@example.test')
  await userEvent.click(screen.getByRole('button', { name: 'Send recovery link' }))
  expect(await screen.findByRole('heading', { name: 'Email Verification' })).toBeTruthy()
  expect(recover).toHaveBeenCalledWith('synthetic@example.test', {
    redirectTo: location.origin + '/platform-auth/recovery',
  })
})
