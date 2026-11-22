import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { accepted, auth, email, fixture, mail, token } from './local-fixtures.mjs'

async function recoveryLink(address) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { messages } = await fetch(mail + '/api/v1/messages', { signal: AbortSignal.timeout(5000) }).then(
      (r) => r.json(),
    )
    const row = messages.find((item) => item.To.some((entry) => entry.Address === address))
    if (row) {
      const message = await fetch(mail + '/api/v1/message/' + encodeURIComponent(row.ID), {
        signal: AbortSignal.timeout(5000),
      }).then((r) => r.json())
      const raw = message.HTML.match(/https?:\/\/[^\s"'<>]+\/(?:auth\/v1\/)?verify\?[^\s"'<>]+/)?.[0]
      if (raw) {
        const url = new URL(raw.replaceAll('&amp;', '&'))
        assert.ok(
          url.protocol === 'http:' &&
            ['localhost', '127.0.0.1'].includes(url.hostname) &&
            ['54321', '55421'].includes(url.port),
        )
        return url
      }
    }
    await delay(500)
  }
  throw new Error('Local recovery email not received')
}
for (const [name, destination] of [
  ['recovery-allowed', 'http://localhost:5173/auth/callback'],
  ['recovery-untrusted', 'https://untrusted.example.test/capture'],
]) {
  await fixture(name)
  const address = email(name)
  accepted(
    await auth('/recover?redirect_to=' + encodeURIComponent(destination), {
      method: 'POST',
      body: { email: address },
    }),
    'Request password recovery',
  )
  const response = await fetch(await recoveryLink(address), {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  })
  assert.ok(response.status >= 300 && response.status < 400)
  const location = new URL(response.headers.get('location'))
  assert.equal(location.origin, 'http://localhost:5173')
  assert.equal(location.pathname, name === 'recovery-allowed' ? '/auth/callback' : '/')
  const access = new URLSearchParams(location.hash.slice(1)).get('access_token')
  assert.ok(access, 'Recovery did not issue a session')
  if (name === 'recovery-allowed') {
    const password = randomBytes(24).toString('base64url')
    accepted(
      await auth('/user', { method: 'PUT', token: access, body: { password } }),
      'Change recovered password',
    )
    accepted(await token('password', { email: address, password }), 'Sign in after password recovery')
  }
}
console.log(
  'PASS Password reset, trusted callback, disallowed external redirect, and sign-in with recovered password',
)
