import nodemailer from 'npm:nodemailer@7.0.11'
import { drainOutbox } from '../_shared/outbox.mjs'

Deno.serve(async (request) => {
  const secret = Deno.env.get('ONBOARDING_WORKER_SECRET')
  if (!secret || request.method !== 'POST' || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return new Response(null, { status: 403 })
  }
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const smtp = Deno.env.get('ONBOARDING_SMTP_HOST')
  // This milestone permits only isolated local service endpoints.
  if (
    !url ||
    !key ||
    !smtp ||
    !['kong', '127.0.0.1', 'localhost'].includes(new URL(url).hostname) ||
    ![
      'mailpit',
      'inbucket',
      '127.0.0.1',
      'localhost',
      'supabase_inbucket_smartresolve-tenant-foundation',
    ].includes(smtp)
  )
    return new Response(null, { status: 503 })
  const transport = nodemailer.createTransport({
    host: smtp,
    port: Number(Deno.env.get('ONBOARDING_SMTP_PORT') ?? '1025'),
    connectionTimeout: 10000,
    socketTimeout: 30000,
  })
  try {
    const sent = await drainOutbox({
      site: 'http://localhost:5173',
      rpc: async (name, data) => {
        const response = await fetch(url + '/rest/v1/rpc/' + name, {
          method: 'POST',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body: JSON.stringify(data),
        })
        if (!response.ok) throw new Error('Outbox request failed.')
        const body = await response.text()
        return body ? JSON.parse(body) : null
      },
      send: async (mail) =>
        transport.sendMail({ ...mail, from: 'SmartResolve Local <onboarding@example.test>' }),
    })
    return Response.json({ sent })
  } catch {
    return Response.json(
      { error: 'Outbox delivery failed; queued messages remain retryable.' },
      { status: 502 },
    )
  }
})
