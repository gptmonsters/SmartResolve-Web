import { createClient } from '@supabase/supabase-js'

export const reviewerPath = '/#/platform-reviewer'
export const recoveryPath = '/platform-auth/recovery'
export const activationPath = '/platform-auth/activate'
const productionEndpoint = 'https://wrmbubtkhjzhdbepcpdq.supabase.co'

export function platformConfiguration(config: {
  development: boolean
  site: string
  origin: string
  endpoint: string
  key: string
}) {
  try {
    const site = new URL(config.site)
    const endpoint = new URL(config.endpoint)
    if (
      site.origin !== config.origin ||
      config.site.replace(/\/$/, '') !== site.origin ||
      config.endpoint.replace(/\/$/, '') !== endpoint.origin
    )
      return null
    const loopback = (value: URL) =>
      value.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(value.hostname)
    if (config.development) {
      if (!loopback(site) || !loopback(endpoint) || !['54321', '55421'].includes(endpoint.port)) return null
      if (!config.key.startsWith('sb_publishable_')) {
        const encoded = config.key.split('.')[1]?.replaceAll('-', '+').replaceAll('_', '/')
        if (!encoded || JSON.parse(atob(encoded)).role !== 'anon') return null
      }
    } else if (
      site.protocol !== 'https:' ||
      endpoint.origin !== productionEndpoint ||
      !/^sb_publishable_[\w-]+$/.test(config.key)
    )
      return null
    return { endpoint: endpoint.origin, site: site.origin, key: config.key }
  } catch {
    return null
  }
}

export function createPlatformClient() {
  if (import.meta.env.VITE_PLATFORM_AUTH !== 'true') return null
  const settings = platformConfiguration({
    development: import.meta.env.DEV,
    origin: window.location.origin,
    site: import.meta.env.VITE_PLATFORM_ORIGIN ?? '',
    endpoint: import.meta.env.VITE_PLATFORM_SUPABASE_URL ?? '',
    key: import.meta.env.VITE_PLATFORM_SUPABASE_PUBLISHABLE_KEY ?? '',
  })
  if (!settings) return null
  return createClient(settings.endpoint, settings.key, {
    db: { schema: 'platform_api' },
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      autoRefreshToken: true,
      persistSession: true,
      storage: window.sessionStorage,
      storageKey: 'smartresolve-platform-session',
    },
  })
}
