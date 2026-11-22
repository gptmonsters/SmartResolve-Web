import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const project = 'smartresolve-tenant-foundation'
const cli = process.env.SMARTRESOLVE_SUPABASE_CLI || 'supabase'
const run = randomBytes(4).toString('hex')
const password = randomBytes(24).toString('base64url')
const statusFile = process.env.SMARTRESOLVE_LOCAL_STATUS_FILE
const config = JSON.parse(
  statusFile
    ? readFileSync(statusFile, 'utf8')
    : execFileSync(cli, ['status', '--output', 'json'], { encoding: 'utf8' }),
)
const fallback = Boolean(statusFile) && new URL(config.API_URL).port === '55421'
const apiPort = fallback ? 55421 : 54321
const api = loopback(config.API_URL, apiPort)
const mail = loopback(config.MAILPIT_URL || config.INBUCKET_URL, fallback ? 55424 : 54324)
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, 'Local Supabase status must include both client keys')

function loopback(value, expectedPort) {
  const url = new URL(value)
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === String(expectedPort))
  assert.equal(url.protocol, 'http:')
  return url.origin
}

async function request(path, { method = 'GET', token, body, schema, admin = false } = {}) {
  const key = admin ? config.SERVICE_ROLE_KEY : config.ANON_KEY
  const response = await fetch(api + path, {
    method,
    headers: {
      apikey: key,
      authorization: 'Bearer ' + (token || key),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(schema ? { 'accept-profile': schema } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  })
  const text = await response.text()
  const value = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  return { status: response.status, value, ok: response.ok }
}

function accepted(result, operation) {
  assert.ok(result.ok, operation + ' failed with HTTP ' + result.status)
  return result.value
}

function denied(result, expected, operation) {
  assert.ok(expected.includes(result.status), operation + ' returned unexpected HTTP ' + result.status)
}

function localSql(query) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      fallback ? 'smartresolve-auth-test-db' : 'supabase_db_' + project,
      'psql',
      '-X',
      '-qAt',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: query, encoding: 'utf8' },
  ).trim()
}

function uuid(value) {
  assert.match(value, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)
  return "'" + value + "'"
}

const email = (name) => name + '-' + run + '@example.test'
const auth = (path, options) => request('/auth/v1' + path, options)
const rest = (path, options) => request('/rest/v1/' + path, options)
const token = (grant, body) => auth('/token?grant_type=' + grant, { method: 'POST', body })
const signIn = async (address) =>
  accepted(await token('password', { email: address, password }), 'Password sign-in')
const jwt = (session) => JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url'))

async function findInvitation(address) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const list = await fetch(mail + '/api/v1/messages', { signal: AbortSignal.timeout(5000) })
    assert.ok(list.ok, 'Mailpit message list unavailable')
    const { messages } = await list.json()
    const match = messages.find((message) => message.To.some(({ Address }) => Address === address))
    if (match) {
      const response = await fetch(mail + '/api/v1/message/' + encodeURIComponent(match.ID), {
        signal: AbortSignal.timeout(5000),
      })
      assert.ok(response.ok, 'Mailpit invitation unavailable')
      const message = await response.json()
      const raw = (message.Text + '\n' + message.HTML).match(
        /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/,
      )?.[0]
      assert.ok(raw, 'Verification URL missing from invitation')
      const verification = new URL(raw.replaceAll('&amp;', '&'))
      assert.equal(loopback(verification, apiPort), api)
      assert.equal(verification.pathname, '/auth/v1/verify')
      return verification
    }
    await delay(500)
  }
  throw new Error('Invitation was not delivered to local Mailpit')
}

async function verifyEmail() {
  const address = email('student-a')
  const invited = accepted(
    await auth('/invite', { method: 'POST', admin: true, body: { email: address } }),
    'Invite',
  )
  assert.ok(!invited.email_confirmed_at, 'Invited account must start unconfirmed')
  denied(await token('password', { email: address, password }), [400, 422], 'Unactivated account sign-in')
  const verification = await fetch(await findInvitation(address), {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  })
  assert.ok(verification.status >= 300 && verification.status < 400, 'Verification must return a redirect')
  const redirect = new URL(verification.headers.get('location'))
  assert.ok(['127.0.0.1', 'localhost'].includes(redirect.hostname))
  const credentials = new URLSearchParams(redirect.hash.slice(1))
  const access = credentials.get('access_token')
  assert.ok(access, 'Verification did not issue a session')
  const confirmed = accepted(await auth('/user', { token: access }), 'Read verified user')
  assert.ok(confirmed.email_confirmed_at)
  assert.equal(confirmed.id, invited.id)
  accepted(await auth('/user', { method: 'PUT', token: access, body: { password } }), 'Set password')
  return signIn(address)
}

async function fixture(name) {
  const address = email(name)
  accepted(
    await auth('/admin/users', {
      method: 'POST',
      admin: true,
      body: { email: address, password, email_confirm: true },
    }),
    'Create synthetic ' + name,
  )
  return signIn(address)
}

function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.toUpperCase().replace(/=+$/, '')]
    .map((character) => {
      const index = alphabet.indexOf(character)
      assert.ok(index >= 0, 'Invalid local TOTP secret')
      return index.toString(2).padStart(5, '0')
    })
    .join('')
  const key = Buffer.from((bits.match(/.{8}/g) || []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const digest = createHmac('sha1', key).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}

async function elevate(session) {
  const factor = accepted(
    await auth('/factors', {
      method: 'POST',
      token: session.access_token,
      body: { factor_type: 'totp', friendly_name: 'Local integration' },
    }),
    'Enroll TOTP',
  )
  const endpoint = '/factors/' + factor.id
  const challenge = accepted(
    await auth(endpoint + '/challenge', {
      method: 'POST',
      token: session.access_token,
      body: {},
    }),
    'Challenge TOTP',
  )
  const elevated = accepted(
    await auth(endpoint + '/verify', {
      method: 'POST',
      token: session.access_token,
      body: { challenge_id: challenge.id, code: totp(factor.totp.secret) },
    }),
    'Verify TOTP',
  )
  assert.equal(jwt(elevated).aal, 'aal2')
  return elevated
}

async function stillValid(session) {
  assert.ok(jwt(session).exp > Date.now() / 1000, 'Original JWT expired during integration checks')
  accepted(await auth('/user', { token: session.access_token }), 'Original JWT still authenticates')
}

export {
  accepted,
  auth,
  denied,
  elevate,
  email,
  fixture,
  jwt,
  localSql,
  mail,
  password,
  rest,
  run,
  signIn,
  stillValid,
  token,
  uuid,
  verifyEmail,
}
