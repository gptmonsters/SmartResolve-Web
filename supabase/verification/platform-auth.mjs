import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createClient } from '@supabase/supabase-js'

const config = JSON.parse(readFileSync(process.env.SMARTRESOLVE_LOCAL_STATUS_FILE, 'utf8'))
const api = 'http://127.0.0.1:55435'
const rest = 'http://127.0.0.1:55436'
const site = 'http://localhost:5173'
function client(key = config.ANON_KEY) {
  return createClient(api, key, {
    db: { schema: 'platform_api' },
    auth: { flowType: 'pkce', detectSessionInUrl: false, autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, options) => {
      const url = new URL(String(input))
      assert.equal(url.origin, api)
      if (url.pathname.startsWith('/auth/v1/')) return fetch(api + url.pathname.slice(8) + url.search, options)
      assert.ok(url.pathname.startsWith('/rest/v1/'))
      return fetch(rest + url.pathname.slice(8) + url.search, options)
    } },
  })
}
function sql(query) {
  return execFileSync('docker', ['exec', '-i', 'smartresolve-auth-test-db', 'psql', '-U', 'postgres', '-d',
    'smartresolve_3g', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: query, encoding: 'utf8' }).trim()
}
function uuid(value) {
  assert.match(value, /^[0-9a-f-]{36}$/i)
  return "'" + value + "'"
}
function ok(result, label) {
  assert.ok(!result.error, label + ': ' + (result.error?.code ?? result.error?.status ?? ''))
  return result.data
}
function code(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.toUpperCase().replace(/=+$/, '')].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from((bits.match(/.{8}/g) || []).map((byte) => Number.parseInt(byte, 2)))
  const step = Buffer.alloc(8)
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const digest = createHmac('sha1', key).update(step).digest()
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}
async function waitForFreshCode() {
  await delay(30_100 - (Date.now() % 30_000))
}
const suffix = randomBytes(5).toString('hex')
const address = 'synthetic-platform-' + suffix + '@example.test'
const password = randomBytes(24).toString('hex') + 'A!'
const operator = client(config.SERVICE_ROLE_KEY)
const candidate = client()
const stranger = client()
const ordinary = 'synthetic-ordinary-' + suffix + '@example.test'
const unverified = 'synthetic-unverified-' + suffix + '@example.test'

assert.ok((await stranger.auth.signUp({ email: ordinary, password })).error, 'Public signup must be disabled')
ok(await operator.auth.admin.createUser({ email: unverified, password, email_confirm: false }), 'Create unverified fixture')
assert.ok((await stranger.auth.signInWithPassword({ email: unverified, password })).error)
ok(await operator.auth.admin.createUser({ email: ordinary, password, email_confirm: true }), 'Create ordinary fixture')
assert.ok((await stranger.auth.signInWithPassword({ email: ordinary, password: password + 'wrong' })).error)
ok(await stranger.auth.signInWithPassword({ email: ordinary, password }), 'Ordinary verified sign-in')
assert.equal(ok(await stranger.rpc('entry_state'), 'Ordinary access probe'), 'denied')
assert.equal((await stranger.rpc('open_console')).error?.code, '42501')
for (const schema of ['public', 'graphql_public', 'app_private']) {
  assert.equal((await stranger.schema(schema).rpc('onboarding_request', { operation: 'track' })).error?.code, 'PGRST106')
}

const invite = ok(await operator.auth.admin.generateLink({ type: 'invite', email: address }), 'Create private invite fixture')
const target = uuid(invite.user.id)
sql('select app_private.prepare_initial_platform_admin(' + target + ')')
ok(await candidate.auth.verifyOtp({ token_hash: invite.properties.hashed_token, type: 'invite' }), 'Verify private email invitation')
assert.equal(ok(await candidate.rpc('entry_state'), 'Setup probe'), 'setup_pending')
ok(await candidate.auth.updateUser({ password }), 'Set invited password')
ok(await candidate.auth.signOut({ scope: 'local' }), 'Sign out of setup session')
ok(await candidate.auth.signInWithPassword({ email: address, password }), 'Real password sign-in')
assert.equal((await candidate.rpc('open_console')).error?.code, '42501')
const factor = ok(await candidate.auth.mfa.enroll({ factorType: 'totp' }), 'Enroll real TOTP')
ok(await candidate.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code(factor.totp.secret) }), 'Verify real TOTP')
assert.equal(ok(await candidate.rpc('entry_state'), 'Probe after TOTP'), 'setup_pending')
sql("select app_private.finish_initial_platform_admin(" + target + ",'Synthetic approval')")
assert.equal(ok(await candidate.rpc('entry_state'), 'AAL2 grant probe'), 'authorized')
ok(await candidate.rpc('open_console'), 'Authorized console')
assert.equal(sql('select count(*) from app_private.platform_console_audit where user_id=' + target), '1')
ok(await candidate.auth.refreshSession(), 'Refresh elevated session')
ok(await candidate.rpc('open_console'), 'Refreshed session remains authorized')
assert.equal(sql('select count(*) from app_private.platform_console_audit where user_id=' + target), '1')

const recovery = client()
ok(await recovery.auth.resetPasswordForEmail(address, { redirectTo: site + '/platform-auth/recovery' }), 'Request PKCE recovery')
let link
for (let attempt = 0; attempt < 20 && !link; attempt++) {
  const { messages } = await fetch('http://127.0.0.1:55424/api/v1/messages').then((response) => response.json())
  const row = messages.find((item) => item.To.some((entry) => entry.Address === address))
  if (row) {
    const mail = await fetch('http://127.0.0.1:55424/api/v1/message/' + encodeURIComponent(row.ID)).then((response) => response.json())
    link = mail.HTML.match(/https?:\/\/[^\s"'<>]+\/(?:auth\/v1\/)?verify\?[^\s"'<>]+/)?.[0]
  }
  if (!link) await delay(500)
}
assert.ok(link, 'Synthetic recovery mail should arrive in Mailpit')
const verification = new URL(link.replaceAll('&amp;', '&'))
assert.ok(['localhost', '127.0.0.1'].includes(verification.hostname))
const verificationResponse = await fetch(api + '/verify' + verification.search, { redirect: 'manual' })
const callback = new URL(verificationResponse.headers.get('location'))
assert.equal(callback.origin + callback.pathname, site + '/platform-auth/recovery')
const exchangeCode = callback.searchParams.get('code')
assert.ok(exchangeCode, 'PKCE recovery code expected')
ok(await recovery.auth.exchangeCodeForSession(exchangeCode), 'Verify PKCE recovery link')
assert.equal(ok(await recovery.rpc('entry_state'), 'Recovery session AAL1'), 'mfa_required')
assert.equal((await recovery.rpc('open_console')).error?.code, '42501')
await waitForFreshCode()
ok(await recovery.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code(factor.totp.secret) }), 'MFA gates recovery')
ok(await recovery.auth.updateUser({ password: password + 'new' }), 'Set recovered password')
ok(await recovery.rpc('open_console'), 'Recovered AAL2 can open console')
sql("update app_private.platform_admins set revoked_at=now() where user_id=" + target)
assert.equal(ok(await recovery.rpc('entry_state'), 'Probe revoked grant'), 'denied')
assert.equal((await recovery.rpc('open_console')).error?.code, '42501')
ok(await recovery.auth.signOut({ scope: 'local' }), 'Secure sign out')
console.log('PASS isolated GoTrue and PostgREST: private invite, email confirmation, invalid credentials, disabled signup, AAL1/AAL2, refresh, recovery through Mailpit, server-side grant revocation, audit and API schema isolation')
