// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import LivePlatformLogin from '../src/features/platform-auth/LivePlatformLogin'

const { signUp, recover } = vi.hoisted(() => ({ signUp: vi.fn(), recover: vi.fn() }))
vi.mock('../src/features/platform-auth/client', async (original) => ({
  ...(await original<typeof import('../src/features/platform-auth/client')>()),
  createPlatformClient: () => ({
    auth: {
      onAuthStateChange: (callback: (event: string, session: null) => void) => {
        callback('INITIAL_SESSION', null)
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      },
      signUp,
      resetPasswordForEmail: recover,
    },
  }),
}))

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  signUp.mockResolvedValue({ error: null })
  recover.mockResolvedValue({ error: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('uses separate registration and email verification screens with the existing signup operation', async () => {
  render(
    <MemoryRouter>
      <LivePlatformLogin />
    </MemoryRouter>,
  )
  await userEvent.click(await screen.findByRole('link', { name: 'Register New Account' }))
  expect(screen.getByRole('heading', { name: 'Register New Account' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  await userEvent.type(screen.getByLabelText('Registration email'), 'synthetic@example.test')
  const password = screen.getByLabelText('Choose a password') as HTMLInputElement
  await userEvent.type(password, 'Synthetic-only-password')
  await userEvent.click(screen.getByRole('button', { name: 'Show choose a password' }))
  expect(password.type).toBe('text')
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByRole('heading', { name: 'Email Verification' })).toBeTruthy()
  expect(signUp).toHaveBeenCalledWith(
    expect.objectContaining({
      email: 'synthetic@example.test',
      options: { emailRedirectTo: location.origin + '/platform-auth/activate' },
    }),
  )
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
