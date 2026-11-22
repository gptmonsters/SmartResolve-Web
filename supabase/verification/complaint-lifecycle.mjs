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
  uuid,
} from './local-fixtures.mjs'

const student = await fixture('case-student')
const other = await fixture('case-other')
const peer = await fixture('case-peer')
const officer = await fixture('case-officer')
const replacement = await fixture('case-backup')
const foreignOfficer = await fixture('case-foreign-officer')
const rootAdmin = await fixture('case-admin')
const platform = await fixture('case-platform')
const [
  tenant,
  foreign,
  studentId,
  otherId,
  peerId,
  officerId,
  replacementId,
  foreignOfficerId,
  adminId,
  unit,
  foreignUnit,
] = Array.from({ length: 11 }, () => randomUUID())
const admin = await elevate(rootAdmin)
const platformAtAal2 = await elevate(platform)
const user = (session) => uuid(jwt(session).sub)
const member = (id, institution, session, role) =>
  '(' + uuid(id) + ',' + uuid(institution) + ',' + user(session) + ",'" + role + "')"
const members = [
  member(studentId, tenant, student, 'student'),
  member(otherId, foreign, other, 'student'),
  member(peerId, tenant, peer, 'student'),
  member(officerId, tenant, officer, 'officer'),
  member(replacementId, tenant, replacement, 'officer'),
  member(foreignOfficerId, foreign, foreignOfficer, 'officer'),
  member(adminId, tenant, admin, 'institution-admin'),
]
localSql(`
  insert into public.institutions(id,code,name,status) values
    (${uuid(tenant)},'QA-${run.toUpperCase()}-A','Synthetic A','active'),
    (${uuid(foreign)},'QA-${run.toUpperCase()}-B','Synthetic B','active');
  insert into public.institution_memberships(id,institution_id,user_id,status)
    select a::uuid,b::uuid,c::uuid,'active' from (values ${members.join(',')}) v(a,b,c,d);
  insert into public.membership_roles(institution_id,membership_id,role_id)
    select b::uuid,a::uuid,r.id from (values ${members.join(',')}) v(a,b,c,d)
    join public.roles r on r.code=v.d;
  insert into public.student_records(institution_id,membership_id,admission_number,display_name)
    values (${uuid(tenant)},${uuid(studentId)},'00014','Private Name ${run}'),
           (${uuid(foreign)},${uuid(otherId)},'00014','Synthetic Student B');
  insert into public.organization_units(id,institution_id,name,unit_type)
    values (${uuid(unit)},${uuid(tenant)},'Synthetic Unit A','department'),
           (${uuid(foreignUnit)},${uuid(foreign)},'Synthetic Unit B','department');
  insert into app_private.platform_admins(user_id) values (${user(platform)});
`)
const request = (session, operation, data = {}, institutionId = tenant) =>
  rest('rpc/complaint_request', {
    method: 'POST',
    token: session?.access_token,
    body: { operation, data: { institutionId, ...data } },
  })
async function ok(session, operation, data = {}, institutionId = tenant) {
  const result = await request(session, operation, data, institutionId)
  return accepted(
    result,
    operation + (result.value?.code ? ' [' + result.value.code + '] ' + result.value.message : ''),
  )
}
const reject = async (session, operation, data, codes = [403], institutionId = tenant) =>
  denied(await request(session, operation, data, institutionId), codes, operation)
const optionsA = await ok(student, 'options')
const optionsB = await ok(other, 'options', {}, foreign)
const payload = {
  requestId: randomUUID(),
  categoryId: optionsA.categories[0].id,
  unitId: unit,
  title: 'Synthetic confidential complaint',
  description: 'Synthetic issue without identifying information',
  priority: 'high',
  confidential: true,
}
await reject(null, 'submit_complaint', payload, [401, 403])
await reject(officer, 'submit_complaint', payload)
await reject(other, 'submit_complaint', payload)
await reject(student, 'submit_complaint', { ...payload, categoryId: optionsB.categories[0].id }, [400])
await reject(student, 'submit_complaint', { ...payload, unitId: foreignUnit }, [400])
const submissions = await Promise.all([
  ok(student, 'submit_complaint', payload),
  ok(student, 'submit_complaint', payload),
])
const complaintId = submissions[0].id
assert.deepEqual(submissions[0], submissions[1])
assert.match(submissions[0].trackingReference, /^SR-[A-F0-9]{20}$/)
await reject(student, 'submit_complaint', { ...payload, title: 'Altered payload' }, [400])
const detail = (session) => ok(session, 'detail', { complaintId })
const version = async () => (await detail(student)).complaint.version
const action = async (session, operation, data = {}) =>
  ok(session, operation, { complaintId, version: await version(), ...data })
const forbidden = async (session, operation, data = {}, codes = [403]) =>
  reject(session, operation, { complaintId, version: await version(), ...data }, codes)

assert.equal((await detail(student)).viewer.owner, true)
assert.deepEqual(await ok(peer, 'list'), [])
await forbidden(peer, 'detail')
assert.deepEqual(await ok(officer, 'list'), [])
await forbidden(officer, 'detail')
await forbidden(other, 'detail')
await reject(other, 'detail', { complaintId }, [403], foreign)
await forbidden(rootAdmin, 'detail')
await forbidden(platformAtAal2, 'detail')
assert.equal((await detail(admin)).identifiedStudent, null)
await forbidden(admin, 'reveal_confidential_identity', { reason: 'Synthetic reason' })
localSql(
  'insert into app_private.complaint_identity_grants(institution_id,membership_id) values (' +
    uuid(tenant) +
    ',' +
    uuid(adminId) +
    ')',
)
await forbidden(rootAdmin, 'reveal_confidential_identity', { reason: 'Synthetic reason' })
await forbidden(admin, 'reveal_confidential_identity', { reason: '' }, [400])
const revealed = await ok(admin, 'reveal_confidential_identity', {
  complaintId,
  reason: 'Synthetic review justification',
})
assert.deepEqual(revealed, { displayName: 'Private Name ' + run, admissionNumber: '00014' })
assert.equal(
  localSql(
    `select count(*) from app_private.complaint_status_events where complaint_id=${uuid(complaintId)} and action='reveal_confidential_identity'`,
  ),
  '1',
)
localSql(`do $$ begin
  update app_private.complaint_status_events set reason='tampered' where complaint_id=${uuid(complaintId)};
  raise exception 'Audit event was editable';
exception when insufficient_privilege then null;
end $$`)
await action(admin, 'review_complaint')
await action(admin, 'confirm_complaint_priority', { priority: 'urgent' })
await forbidden(admin, 'assign_complaint', { officerId: foreignOfficerId }, [400])
await action(admin, 'assign_complaint', { officerId })
await forbidden(officer, 'assign_complaint', { officerId: replacementId })
await forbidden(officer, 'reveal_confidential_identity', { reason: 'Synthetic reason' })
const asOfficer = await detail(officer)
assert.equal(asOfficer.identifiedStudent, null)
assert.ok(!JSON.stringify(asOfficer).includes('Private Name ' + run))
assert.ok(!JSON.stringify(asOfficer).includes(jwt(student).sub))
assert.ok(!asOfficer.timeline.some((event) => event.action === 'reveal_confidential_identity'))
await forbidden(officer, 'submit_resolution', { body: 'Skipping start' }, [400])
await action(officer, 'start_complaint_work')
await action(officer, 'add_progress', { body: 'Synthetic progress' })
await action(student, 'add_complaint_message', { body: 'Additional synthetic detail' })
await action(officer, 'add_internal_note', { body: 'Staff only note' })
assert.deepEqual((await detail(student)).notes, [])
assert.ok(!JSON.stringify(await detail(student)).includes('Staff only note'))
assert.ok(!(await detail(officer)).messages.some((m) => 'actor_id' in m))
await forbidden(admin, 'assign_complaint', { officerId: replacementId }, [400])
await action(admin, 'assign_complaint', { officerId: replacementId, reason: 'Synthetic reassignment' })
await forbidden(officer, 'detail')
await action(replacement, 'start_complaint_work')
await action(replacement, 'submit_resolution', { body: 'First proposed resolution' })
await forbidden(replacement, 'approve_complaint_closure')
assert.deepEqual((await detail(student)).resolutions, [])
await action(admin, 'reject_complaint_resolution', { reason: 'Needs follow-up' })
assert.equal((await detail(replacement)).resolutions[0].status, 'returned')
await action(replacement, 'submit_resolution', { body: 'Second proposed resolution' })
const currentVersion = await version()
const reviewPayload = { complaintId, version: currentVersion }
const reviewed = await Promise.all([
  request(admin, 'approve_complaint_closure', reviewPayload),
  request(admin, 'approve_complaint_closure', reviewPayload),
])
assert.equal(reviewed.filter((r) => r.ok).length, 1)
assert.equal(reviewed.find((r) => !r.ok).status, 409)
assert.equal((await detail(student)).resolutions[0].status, 'accepted')
await forbidden(replacement, 'submit_feedback', { rating: 5 })
await forbidden(student, 'submit_feedback', { rating: 6 }, [400])
await action(student, 'submit_feedback', { rating: 5, comment: 'Synthetic feedback' })
await forbidden(student, 'submit_feedback', { rating: 4 }, [409])
await ok(admin, 'reopening_window', { days: 0 })
await forbidden(student, 'request_complaint_reopening', { reason: 'Synthetic reopening' }, [400])
await ok(admin, 'reopening_window', { days: 14 })
localSql(`update app_private.complaints set closed_at=now()-interval '15 days' where id=${uuid(complaintId)}`)
await forbidden(student, 'request_complaint_reopening', { reason: 'Expired reopening' }, [400])
localSql(`update app_private.complaints set closed_at=now() where id=${uuid(complaintId)}`)
await action(student, 'request_complaint_reopening', { reason: 'Synthetic reopening' })
await forbidden(student, 'request_complaint_reopening', { reason: 'Duplicate reopening' }, [409])
await action(admin, 'decide_complaint_reopening', { approved: false, reason: 'No further grounds' })
await action(student, 'request_complaint_reopening', { reason: 'New details' })
await action(admin, 'decide_complaint_reopening', { approved: true, reason: 'Synthetic details accepted' })
const reopened = await detail(student)
assert.equal(reopened.complaint.status, 'reopened')
assert.equal(reopened.complaint.resolution_cycle, 2)
assert.equal(reopened.feedback[0].cycle, 1)
assert.deepEqual(reopened.reopening.map((r) => r.status).sort(), ['approved', 'rejected'])
await forbidden(replacement, 'detail')
await action(admin, 'assign_complaint', { officerId })
await action(officer, 'start_complaint_work')
await action(officer, 'submit_resolution', { body: 'Second-cycle resolution' })
await action(admin, 'approve_complaint_closure')
await action(student, 'submit_feedback', { rating: 4 })
assert.deepEqual(
  (await detail(student)).feedback.map((row) => row.cycle),
  [1, 2],
)

localSql(`delete from public.membership_roles where membership_id=${uuid(officerId)}`)
await stillValid(officer)
await forbidden(officer, 'detail')
localSql(`update public.institutions set status='suspended' where id=${uuid(tenant)}`)
await stillValid(student)
await reject(student, 'list', {})
await reject(admin, 'list', {})
assert.deepEqual(await ok(other, 'list', {}, foreign), [])
const privateIdentity = await rest('complaint_identities', {
  token: admin.access_token,
  schema: 'app_private',
})
denied(privateIdentity, [406], 'private identity schema')
console.log(
  'PASS live authenticated complaint submission, tenant/owner/assignment enforcement, confidential reveal, concurrent closure, resolution cycles, feedback, reopening, revocation, and suspension',
)
