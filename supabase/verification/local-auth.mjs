import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  accepted,
  denied,
  elevate,
  fixture,
  jwt,
  localSql,
  rest,
  run,
  stillValid,
  token,
  uuid,
  verifyEmail,
} from './local-fixtures.mjs'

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
