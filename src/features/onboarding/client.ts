import { createClient } from '@supabase/supabase-js'

import { productionEndpoint, productionOrigin, productionPublishableKey } from '../platform-auth/client'
export function localBackendAllowed(enabled: boolean, origin: string, endpoint: string) {
  if (!enabled) return false
  try {
    const site = new URL(origin)
    const api = new URL(endpoint)
    const local = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname)
    return (
      local(site) &&
      local(api) &&
      api.protocol === 'http:' &&
      ['54321', '55421'].includes(api.port) &&
      api.pathname === '/' &&
      api.href === api.origin + '/'
    )
  } catch {
    return false
  }
}

const endpoint = import.meta.env.DEV ? (import.meta.env.VITE_LOCAL_SUPABASE_URL ?? '') : ''
const publishableKey = import.meta.env.DEV ? (import.meta.env.VITE_LOCAL_SUPABASE_PUBLISHABLE_KEY ?? '') : ''
const origin = typeof window === 'undefined' ? '' : window.location.origin
function publicKey(key: string) {
  if (key.startsWith('sb_publishable_')) return true
  try {
    return JSON.parse(atob(key.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon'
  } catch {
    return false
  }
}

export const localClient =
  import.meta.env.PROD && origin === productionOrigin
    ? createClient(productionEndpoint, productionPublishableKey, {
        db: { schema: 'institution_api' },
        auth: { flowType: 'pkce', storageKey: 'smartresolve-institution-session', detectSessionInUrl: true },
      })
    :
  localBackendAllowed(
    import.meta.env.DEV && import.meta.env.VITE_LOCAL_ONBOARDING === 'true',
    origin,
    endpoint,
  ) && publicKey(publishableKey)
    ? createClient(endpoint, publishableKey, {
        auth: { flowType: 'pkce', storageKey: 'smartresolve-local-auth', detectSessionInUrl: true },
      })
    : null

export async function onboardingRequest<T>(
  operation: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  if (!localClient) throw new Error('Onboarding is unavailable.')
  const { data: result, error } = await localClient.rpc('onboarding_request', { operation, data })
  if (error) throw new Error(error.message)
  if (result?.error) throw new Error(result.error)
  return result as T
}
