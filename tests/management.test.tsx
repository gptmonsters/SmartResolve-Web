// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import LocalManagement, { PlatformManagement } from '../src/features/management/LocalManagement'

const { rpc, onAuthStateChange } = vi.hoisted(() => ({ rpc: vi.fn(), onAuthStateChange: vi.fn() }))
vi.mock('../src/features/onboarding/client', () => ({ localClient: { rpc, auth: { onAuthStateChange } } }))

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  rpc.mockReset()
  onAuthStateChange.mockReset()
})

it('requests bounded institution reports and distinguishes proposed and closed complaints', async () => {
  onAuthStateChange.mockImplementation((listener) => {
    listener('INITIAL_SESSION', { user: { id: 'synthetic' } })
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
  rpc.mockImplementation(async (_rpc, { operation }) => ({
    data: operation === 'options'
      ? { name: 'Synthetic Campus', settings: null, categories: [], officers: [], units: [] }
      : { timezone: 'UTC', from: '2026-01-01', toExclusive: '2026-02-01', metrics: { total: 2, resolution_submitted: 1, closed: 1 }, groups: [], satisfaction: [], officers: [], reassignments: [] },
  }))
  render(<MemoryRouter initialEntries={['/portal/institution-admin/reports?institution=tenant-a']}><LocalManagement settings={false} /></MemoryRouter>)
  await userEvent.selectOptions(await screen.findByLabelText('Trend period'), 'quarter')
  await userEvent.click(screen.getByRole('button', { name: 'Generate report' }))
  expect(await screen.findByText('resolution submitted', { selector: 'dt' })).toBeTruthy()
  expect(screen.getByText('closed', { selector: 'dt' })).toBeTruthy()
  expect(rpc).toHaveBeenCalledWith('institution_management', {
    operation: 'analytics', data: { institutionId: 'tenant-a', filters: { period: 'quarter' } },
  })
})

it('keeps governance controls hidden when the platform authorization fails', async () => {
  rpc.mockResolvedValue({ error: { message: 'Platform administrator with MFA required' } })
  render(<PlatformManagement />)
  await userEvent.click(screen.getByRole('button', { name: 'Load platform overview' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Platform administrator with MFA required')
  expect(screen.queryByRole('button', { name: 'Suspend institution' })).toBeNull()
})
