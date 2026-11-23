import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import {
  accepted,
  denied,
  elevate,
  email,
  fixture,
  jwt,
  localSql,
  mail,
  rest,
  run,
  uuid,
} from './local-fixtures.mjs'

function request(session, operation, data) {
  return rest('rpc/onboarding_request', {
    method: 'POST',
    token: session?.access_token,
    body: { operation, data },
  })
}
const valid = async (session, operation, data = {}) => {
  const result = accepted(await request(session, operation, data), operation)
  assert.ok(!result?.error, operation + ' rejected the request')
  return result
}
const invalidInvite = async (session, token, admissionNumber) => {
  const result = accepted(await request(session, 'accept', { token, admissionNumber }), 'Reject invitation')
  assert.ok(result.error, 'Invitation should have been denied')
}
const application = (name) => ({
  requestId: randomUUID(),
  name: name + ' ' + run,
  institutionType: 'University',
  contactEmail: email('contact'),
  address: 'Synthetic test address',
  representativeName: 'Synthetic Representative',
  evidence: 'Local synthetic verification',
})
async function receiveInvite(address) {
  for (let i = 0; i < 20; i++) {
    const { messages } = await fetch(mail + '/api/v1/messages').then((r) => r.json())
    const found = messages.find(
      (item) =>
        item.Subject === 'Your SmartResolve invitation' && item.To.some((to) => to.Address === address),
    )
    if (found) {
      const item = await fetch(mail + '/api/v1/message/' + encodeURIComponent(found.ID)).then((r) => r.json())
      const token = item.Text.match(/#\/accept-invitation\/([a-f0-9]{64})/)?.[1]
      if (token) return token
    }
    await delay(500)
  }
  throw new Error('Local invitation email not received')
}
function deliver() {
  execFileSync(process.execPath, [fileURLToPath(new URL('./deliver-onboarding.mjs', import.meta.url))], {
    stdio: 'inherit',
  })
}

const applicant = await fixture('applicant')
const applicant2 = await fixture('second-applicant')
const student = await fixture('new-student')
const officer = await fixture('invited-officer')
const reviewer = await fixture('reviewer')
localSql('insert into app_private.platform_admins(user_id) values (' + uuid(jwt(reviewer).sub) + ')')
denied(await request(reviewer, 'review_queue', {}), [403], 'Review queue at AAL1')
const platform = await elevate(reviewer)
denied(await request(applicant, 'review_queue', {}), [403], 'Review queue without grant')
denied(
  await request(null, 'apply', application('Unauthenticated')),
  [401, 403],
  'Application without verified session',
)

const form = application('First Institute')
const first = await valid(applicant, 'apply', form)
assert.equal(first.status, 'submitted')
assert.equal((await valid(applicant, 'apply', form)).trackingToken, first.trackingToken)
assert.ok(
  accepted(
    await request(applicant, 'apply', { ...form, name: 'Different Name' }),
    'Conflicting idempotency key',
  ).error,
)
assert.ok(
  accepted(await request(applicant2, 'apply', { ...form, requestId: randomUUID() }), 'Duplicate application')
    .error,
)
assert.deepEqual(await valid(null, 'track', { token: first.trackingToken }), { status: 'submitted' })
assert.deepEqual(await valid(null, 'track', { token: '0'.repeat(64) }), { status: null })
const queue = await valid(platform, 'review_queue')
const item = queue.find((entry) => entry.institution_name === form.name)
assert.ok(item)
assert.equal(item.representative_email, email('applicant'))
assert.ok(!('tracking_hash' in item))
await valid(platform, 'review', {
  applicationId: item.id,
  requestId: randomUUID(),
  action: 'additional_information_requested',
  reason: 'Address clarification',
})
assert.deepEqual(await valid(null, 'track', { token: first.trackingToken }), {
  status: 'additional_information_requested',
})
await valid(applicant, 'respond', {
  token: first.trackingToken,
  requestId: randomUUID(),
  reason: 'Synthetic address provided',
})
const approval = { applicationId: item.id, requestId: randomUUID(), action: 'approved' }
const approvals = await Promise.all([
  valid(platform, 'review', approval),
  valid(platform, 'review', approval),
])
const institutionId = approvals[0].institutionId
assert.equal(approvals[1].institutionId, institutionId)
assert.equal(
  localSql(
    'select count(*) from app_private.onboarding_invitations where institution_id=' + uuid(institutionId),
  ),
  '1',
)
assert.equal(
  localSql('select count(*) from public.institution_settings where institution_id=' + uuid(institutionId)),
  '1',
)
denied(
  await request(platform, 'review', { ...approval, requestId: randomUUID() }),
  [400],
  'New request after approval',
)
assert.deepEqual(await valid(null, 'track', { token: first.trackingToken }), { status: 'approved' })
for (let attempt = 0; attempt < 8; attempt++) {
  const invalid = accepted(
    await request(applicant, 'apply', { ...form, requestId: randomUUID(), name: '' }),
    'Invalid application rate bucket',
  )
  assert.ok(invalid.error)
}
const rate = accepted(
  await request(applicant, 'apply', application('Rate limited')),
  'Check submission rate limit',
)
assert.equal(rate.error, 'Try again shortly')
console.log(
  'PASS registration, public tracking, duplicate and concurrent decisions, rate limiting, and review authorization',
)

const secondForm = application('Rejected Institute')
await valid(applicant2, 'apply', secondForm)
const second = (await valid(platform, 'review_queue')).find(
  (entry) => entry.institution_name === secondForm.name,
)
denied(
  await request(platform, 'review', {
    applicationId: second.id,
    requestId: randomUUID(),
    action: 'rejected',
  }),
  [400],
  'Rejection without reason',
)
await valid(platform, 'review', {
  applicationId: second.id,
  requestId: randomUUID(),
  action: 'rejected',
  reason: 'Synthetic rejection',
})
const thirdForm = application('Second Approved Institute')
const third = await valid(applicant2, 'apply', thirdForm)
const thirdRecord = (await valid(platform, 'review_queue')).find(
  (entry) => entry.institution_name === thirdForm.name,
)
const secondInstitution = (
  await valid(platform, 'review', {
    applicationId: thirdRecord.id,
    requestId: randomUUID(),
    action: 'approved',
  })
).institutionId
assert.equal((await valid(null, 'track', { token: third.trackingToken })).status, 'approved')

deliver()
const firstToken = await receiveInvite(email('applicant'))
await invalidInvite(applicant2, firstToken)
await valid(applicant, 'accept', { token: firstToken })
const inbox = async (session) =>
  accepted(await rest('rpc/complaint_services', {
    method: 'POST',
    token: session.access_token,
    body: { operation: 'inbox', data: {} },
  }), 'Onboarding notifications')
const applicantNotices = (await inbox(applicant)).items.map((item) => item.kind)
for (const kind of ['application_additional_information_requested', 'application_approved', 'staff_invited', 'membership_activated'])
  assert.ok(applicantNotices.includes(kind), 'Missing onboarding event ' + kind)
assert.ok(!(await inbox(officer)).items.some((item) => item.kind === 'application_approved'))

await invalidInvite(applicant, firstToken)
denied(await request(applicant, 'invitations', { institutionId }), [403], 'Institution admin at AAL1')
const admin = await elevate(applicant)
denied(
  await request(admin, 'invitations', { institutionId: secondInstitution }),
  [403],
  'Cross-tenant onboarding',
)
denied(
  await request(admin, 'staff_invite', {
    institutionId,
    email: email('officer'),
    name: 'Officer',
    role: 'platform-admin',
  }),
  [403],
  'Platform role assignment',
)
denied(
  await request(admin, 'staff_invite', {
    institutionId,
    email: email('applicant'),
    name: 'Applicant',
    role: 'institution-admin',
  }),
  [403],
  'Self-invitation',
)
const rows = [{ name: 'Synthetic Student', email: email('new-student'), admissionNumber: '00073' }]
assert.deepEqual(
  (await valid(admin, 'student_preview', { institutionId, rows: [...rows, ...rows] })).errors.map(
    (row) => row.row,
  ),
  [2],
)
const batch = { institutionId, rows, requestId: randomUUID() }
assert.equal((await valid(admin, 'student_import', batch)).created, 1)
assert.equal((await valid(admin, 'student_import', batch)).created, 1)
assert.equal((await valid(admin, 'student_preview', { institutionId, rows })).errors.length, 1)
const staff = await valid(admin, 'staff_invite', {
  institutionId,
  email: email('invited-officer'),
  name: 'Synthetic Officer',
  role: 'officer',
})
deliver()
const studentToken = await receiveInvite(email('new-student'))
const officerToken = await receiveInvite(email('invited-officer'))
await invalidInvite(officer, studentToken, '00073')
await invalidInvite(student, studentToken, '73')
await valid(student, 'accept', { token: studentToken, admissionNumber: '00073' })
assert.ok((await inbox(student)).items.some((item) => item.kind === 'student_activation_invited'))
await invalidInvite(student, studentToken, '00073')
const officerNotice = (await inbox(officer)).items.find((item) => item.kind === 'staff_invited')
assert.ok(officerNotice)
await valid(admin, 'revoke', { institutionId, invitationId: staff.invitationId })
assert.ok(!(await inbox(officer)).items.some((item) => item.id === officerNotice.id))
await invalidInvite(officer, officerToken)
const otherAdminToken = await receiveInvite(email('second-applicant'))
await valid(applicant2, 'accept', { token: otherAdminToken })
const otherAdmin = await elevate(applicant2)
const otherStaff = await valid(otherAdmin, 'staff_invite', {
  institutionId: secondInstitution,
  email: email('new-student'),
  name: 'Student Joining as Officer',
  role: 'officer',
})
deliver()
const otherInvite = await receiveInvite(email('new-student'))
await valid(student, 'accept', { token: otherInvite })
const memberships = accepted(
  await rest('institution_memberships?select=institution_id', { token: student.access_token }),
  'List authorized memberships',
)
assert.equal(new Set(memberships.map((member) => member.institution_id)).size, 2)
const expired = await valid(otherAdmin, 'staff_invite', {
  institutionId: secondInstitution,
  email: email('invited-officer'),
  name: 'Officer',
  role: 'officer',
})
deliver()
const expiredToken = await receiveInvite(email('invited-officer'))
localSql(
  "update app_private.onboarding_invitations set expires_at=now()-interval '1 minute' where id=" +
    uuid(expired.invitationId),
)
await invalidInvite(officer, expiredToken)
assert.ok(!(await inbox(officer)).items.some((item) => item.kind === 'staff_invited'))
assert.ok(otherStaff.invitationId)
console.log(
  'PASS email outbox, admin activation and MFA, student CSV/activation, revoked/expired/reused/wrong-recipient invitations, and multi-institution membership',
)

const document = randomUUID()
localSql(`insert into app_private.verification_documents(id,application_id,uploaded_by,mime_type,bytes,status)
 values (${uuid(document)},${uuid(item.id)},${uuid(jwt(applicant).sub)},'application/pdf',12,'quarantined')`)
const documents = (session, documentId) =>
  rest('rpc/review_verification_documents', {
    method: 'POST',
    token: session.access_token,
    body: { application: item.id, document: documentId },
  })
denied(await documents(admin), [403], 'Institution admin verification documents')
denied(await documents(reviewer), [403], 'AAL1 reviewer verification documents')
const metadata = accepted(await documents(platform), 'Reviewer document metadata')
assert.deepEqual(metadata, [{ id: document, mimeType: 'application/pdf', bytes: 12, status: 'quarantined' }])
denied(await documents(platform, document), [403], 'Quarantined verification document download')
console.log('PASS verified platform reviewer document metadata and fail-closed quarantined download')
