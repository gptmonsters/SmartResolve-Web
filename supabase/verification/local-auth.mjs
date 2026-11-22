import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const project = 'smartresolve-tenant-foundation'
const cli = process.env.SMARTRESOLVE_SUPABASE_CLI || 'supabase'
const run = randomBytes(4).toString('hex')
const password = randomBytes(24).toString('base64url')
const config = JSON.parse(execFileSync(cli, ['status', '--output', 'json'], { encoding: 'utf8' }))
const api = loopback(config.API_URL, 54321)
const mail = loopback(config.MAILPIT_URL || config.INBUCKET_URL, 54324)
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
      'supabase_db_' + project,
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
      assert.equal(loopback(verification, 54321), api)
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

const orgA = randomUUID()
const orgB = randomUUID()
const memberA = randomUUID()
const memberB = randomUUID()
const memberOfficer = randomUUID()
const memberAdmin = randomUUID()
const prefix = ('T' + run).toUpperCase()

let studentA = await verifyEmail()
assert.equal(jwt(studentA).aal, 'aal1')
assert.equal(jwt(studentA).sub, studentA.user.id)
assert.match(jwt(studentA).session_id, /^[0-9a-f-]{36}$/)
const oldSession = jwt(studentA).session_id
const oldRefresh = studentA.refresh_token
studentA = accepted(await token('refresh_token', { refresh_token: oldRefresh }), 'Refresh real JWT')
assert.equal(jwt(studentA).session_id, oldSession)
assert.ok(studentA.refresh_token !== oldRefresh, 'Refresh token was not rotated')
console.log(
  'PASS local email delivery, email verification, password authentication, signed session and refresh',
)

const studentB = await fixture('student-b')
const officer = await fixture('officer')
const admin = await fixture('institution-admin')
const platform = await fixture('platform-admin')
const actor = (session) => uuid(jwt(session).sub)
localSql(`
  begin;
  insert into public.institutions (id, code, name, status) values
    (${uuid(orgA)}, '${prefix}-A', 'Synthetic Institution A', 'active'),
    (${uuid(orgB)}, '${prefix}-B', 'Synthetic Institution B', 'active');
  insert into public.institution_memberships (id, institution_id, user_id, status) values
    (${uuid(memberA)}, ${uuid(orgA)}, ${actor(studentA)}, 'active'),
    (${uuid(memberB)}, ${uuid(orgB)}, ${actor(studentB)}, 'active'),
    (${uuid(memberOfficer)}, ${uuid(orgA)}, ${actor(officer)}, 'active'),
    (${uuid(memberAdmin)}, ${uuid(orgA)}, ${actor(admin)}, 'active');
  insert into public.membership_roles (institution_id, membership_id, role_id)
    select institution_id, members.id, roles.id from
    (values (${uuid(memberA)}::uuid, 'student'), (${uuid(memberB)}::uuid, 'student'),
      (${uuid(memberOfficer)}::uuid, 'officer'), (${uuid(memberAdmin)}::uuid, 'institution-admin')) as seed(member_id, role_code)
    join public.institution_memberships members on members.id = seed.member_id
    join public.roles roles on roles.code = seed.role_code;
  insert into public.student_records (institution_id, membership_id, admission_number, display_name) values
    (${uuid(orgA)}, ${uuid(memberA)}, '00123', 'Synthetic Student A'),
    (${uuid(orgB)}, ${uuid(memberB)}, '00123', 'Synthetic Student B');
  insert into app_private.platform_admins (user_id) values (${actor(platform)});
  commit;
`)

const records = async (session) =>
  accepted(
    await rest(
      'student_records?select=institution_id,admission_number&institution_id=in.(' + orgA + ',' + orgB + ')',
      { token: session.access_token },
    ),
    'Read tenant student records',
  )
assert.deepEqual(await records(studentA), [{ institution_id: orgA, admission_number: '00123' }])
assert.deepEqual(await records(studentB), [{ institution_id: orgB, admission_number: '00123' }])
assert.deepEqual(await records(officer), [])
assert.deepEqual(await records(admin), [])

const createRecord = (session, tenant) =>
  rest('student_records', {
    method: 'POST',
    token: session.access_token,
    body: { institution_id: tenant, admission_number: '00456', display_name: 'Synthetic record' },
  })
denied(await createRecord(admin, orgA), [403], 'Tenant admin at AAL1 write')
const elevatedAdmin = await elevate(admin)
assert.equal((await records(elevatedAdmin)).length, 1)
accepted(await createRecord(elevatedAdmin, orgA), 'Tenant admin at AAL2 write')
denied(await createRecord(elevatedAdmin, orgB), [403], 'Cross-tenant write')
console.log(
  'PASS real tenant-scoped reads, spoofed writes, TOTP enrollment and AAL1/AAL2 tenant administration',
)

const changeStatus = (session, next_status) =>
  rest('rpc/set_institution_status', {
    method: 'POST',
    token: session.access_token,
    body: { tenant: orgA, next_status, change_reason: 'Local integration test' },
  })
denied(
  await rest('platform_admins', { token: elevatedAdmin.access_token, schema: 'app_private' }),
  [406],
  'Private API schema',
)
denied(
  await rest('platform_admins', { token: elevatedAdmin.access_token }),
  [404],
  'Private grants in public API',
)
denied(await changeStatus(elevatedAdmin, 'suspended'), [403], 'Tenant admin platform RPC')
denied(await changeStatus(platform, 'suspended'), [403], 'Platform admin at AAL1')
const elevatedPlatform = await elevate(platform)
assert.deepEqual(await records(elevatedPlatform), [])
accepted(await changeStatus(elevatedPlatform, 'suspended'), 'Platform admin suspends tenant at AAL2')
await stillValid(studentA)
assert.deepEqual(await records(studentA), [])
await stillValid(elevatedAdmin)
assert.deepEqual(await records(elevatedAdmin), [])
assert.equal((await records(studentB)).length, 1)
accepted(await changeStatus(elevatedPlatform, 'active'), 'Platform admin reactivates tenant at AAL2')
assert.equal((await records(studentA)).length, 1)
assert.equal(
  localSql('select count(*) from public.institution_status_events where institution_id = ' + uuid(orgA)),
  '2',
)
console.log(
  'PASS private grants inaccessible, privileged RPC gated by grant and MFA, suspension enforced with valid tokens',
)

localSql("update public.institution_memberships set status = 'suspended' where id = " + uuid(memberA))
await stillValid(studentA)
assert.deepEqual(await records(studentA), [])
localSql('delete from public.membership_roles where membership_id = ' + uuid(memberAdmin))
await stillValid(elevatedAdmin)
assert.deepEqual(await records(elevatedAdmin), [])
denied(await createRecord(elevatedAdmin, orgA), [403], 'Revoked role using original AAL2 token')
localSql('update app_private.platform_admins set revoked_at = now() where user_id = ' + actor(platform))
await stillValid(elevatedPlatform)
denied(
  await changeStatus(elevatedPlatform, 'suspended'),
  [403],
  'Revoked platform grant using original AAL2 token',
)
console.log(
  'PASS membership suspension, tenant role revocation and platform grant revocation with the original JWTs',
)
