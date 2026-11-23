import { expect, it } from 'vitest'
import { platformConfiguration } from '../src/features/platform-auth/client'

const hosted = {
  development: false,
  site: 'https://smart-resolve-web.vercel.app',
  origin: 'https://smart-resolve-web.vercel.app',
  endpoint: 'https://wrmbubtkhjzhdbepcpdq.supabase.co',
  key: 'sb_publishable_synthetic',
}

it('requires the reviewed hosted project, exact site and a publishable key', () => {
  expect(platformConfiguration(hosted)?.endpoint).toBe(hosted.endpoint)
  expect(platformConfiguration({ ...hosted, origin: 'https://unapproved-preview.vercel.app' })).toBeNull()
  expect(platformConfiguration({ ...hosted, endpoint: 'https://another.supabase.co' })).toBeNull()
  expect(platformConfiguration({ ...hosted, key: 'sb_secret_synthetic' })).toBeNull()
  expect(platformConfiguration({ ...hosted, site: hosted.site + '/unexpected' })).toBeNull()
})

it('does not permit a development server to use the hosted project', () => {
  const local = {
    ...hosted,
    development: true,
    site: 'http://127.0.0.1:5173',
    origin: 'http://127.0.0.1:5173',
  }
  expect(platformConfiguration(local)).toBeNull()
  expect(platformConfiguration({ ...local, endpoint: 'http://127.0.0.1:55421' })).toBeTruthy()
})
