Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  const allowed = ['http://localhost:5173', 'http://127.0.0.1:5173']
  if (origin && !allowed.includes(origin)) return new Response(null, { status: 403 })
  const headers = {
    'cache-control': 'no-store',
    'access-control-allow-origin': origin || allowed[0],
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'Origin',
  }
  const reject = (status: number) => new Response(null, { status, headers })
  if (request.method === 'OPTIONS') return reject(204)
  if (request.method !== 'POST') return reject(405)
  const base = new URL(Deno.env.get('SUPABASE_URL') || 'http://invalid')
  const publicBase = new URL(Deno.env.get('ONBOARDING_LOCAL_PUBLIC_API') || 'http://127.0.0.1:54321')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  const admin = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('authorization')
  if (
    !['kong', 'localhost', '127.0.0.1'].includes(base.hostname) ||
    base.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(publicBase.hostname) ||
    publicBase.protocol !== 'http:' ||
    !['54321', '55421'].includes(publicBase.port) ||
    !anon ||
    !admin
  )
    return reject(503)
  if (!authorization?.startsWith('Bearer ')) return reject(401)
  try {
    const input = await request.json()
    const id = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
    if (
      typeof input.application !== 'string' ||
      typeof input.document !== 'string' ||
      !id.test(input.application) ||
      !id.test(input.document)
    )
      return reject(400)
    const access = await fetch(new URL('/rest/v1/rpc/review_verification_documents', base), {
      method: 'POST',
      headers: { authorization, apikey: anon, 'content-type': 'application/json' },
      body: JSON.stringify({ application: input.application, document: input.document }),
    })
    if (!access.ok) return reject(access.status === 401 ? 401 : 403)
    const { objectKey } = await access.json()
    if (typeof objectKey !== 'string' || !id.test(objectKey)) return reject(403)
    const signed = await fetch(
      new URL('/storage/v1/object/sign/institution-verification/' + objectKey, base),
      {
        method: 'POST',
        headers: { authorization: 'Bearer ' + admin, apikey: admin, 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: 60 }),
      },
    )
    if (!signed.ok) return reject(404)
    const { signedURL } = await signed.json()
    if (typeof signedURL !== 'string' || !signedURL.startsWith('/object/sign/')) return reject(502)
    return Response.json({ url: new URL('/storage/v1' + signedURL, publicBase).href }, { headers })
  } catch {
    return reject(400)
  }
})
