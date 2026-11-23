import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { accepted, denied, elevate, fixture, jwt, localSql, rest, run, uuid } from './local-fixtures.mjs'

const adminAal1 = await fixture('report-admin')
const platformAal1 = await fixture('report-platform')
const backupAal1 = await fixture('report-recovery')
const admin = await elevate(adminAal1)
const platform = await elevate(platformAal1)
const backup = await elevate(backupAal1)
const tenant = randomUUID()
const other = randomUUID()
const member = randomUUID()
const actor = (session) => uuid(jwt(session).sub)

localSql(`
  insert into public.institutions(id,code,name,status) values
    (${uuid(tenant)},'REP-${run.toUpperCase()}-A','Synthetic A','active'),
    (${uuid(other)},'REP-${run.toUpperCase()}-B','Synthetic B','active');
  insert into public.institution_memberships(id,institution_id,user_id,status)
    values(${uuid(member)},${uuid(tenant)},${actor(admin)},'active');
  insert into public.membership_roles(institution_id,membership_id,role_id)
    select ${uuid(tenant)},${uuid(member)},id from public.roles where code='institution-admin';
  insert into app_private.platform_admins(user_id) values(${actor(platform)});
  select app_private.manage_platform_grant(${actor(platform)},${actor(backup)},'grant','Synthetic recovery administrator');
`)

const invoke = (session, rpc, operation, data = {}) =>
  rest('rpc/' + rpc, { method: 'POST', token: session.access_token, body: { operation, data } })
const report = (session, operation, fields) =>
  invoke(session, 'institution_management', operation, { institutionId: tenant, ...fields })
const governance = (session, operation, fields) => invoke(session, 'platform_governance', operation, fields)
denied(await report(adminAal1, 'analytics'), [403], 'Tenant reports require AAL2')
denied(await report(admin, 'analytics', { institutionId: other }), [403], 'Other tenant denied')
denied(await governance(platformAal1, 'overview'), [403], 'Platform reports require AAL2')
denied(await governance(admin, 'overview'), [403], 'Tenant admin has no platform grant')
assert.equal(accepted(await report(admin, 'analytics'), 'Empty report').metrics.total, 0)
accepted(
  await report(admin, 'save_settings', {
    name: 'Reporting integration',
    color: '#087C58',
    timezone: 'Africa/Lagos',
    retentionDays: 30,
    reopeningDays: 14,
    priorities: { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' },
  }),
  'Save institution configuration',
)
assert.equal(
  accepted(await report(admin, 'options'), 'Read institution settings').settings.timezone,
  'Africa/Lagos',
)
const pdf = accepted(await report(admin, 'export', { format: 'pdf' }), 'PDF export').content
assert.match(pdf, /^%PDF-1\.4/)
const pdfIndex = Number(/startxref\n(\d+)/.exec(pdf)[1])
assert.equal(pdf.slice(pdfIndex, pdfIndex + 4), 'xref')
const csv = accepted(await report(admin, 'export', { format: 'csv' }), 'CSV export').content
assert.match(csv, /^section,label,value\r\n/)
const audit = accepted(await report(admin, 'audit'), 'Tenant audit log')
assert.ok(audit.some((entry) => entry.action === 'report.export'))
assert.ok(audit.some((entry) => entry.action === 'institution.settings_saved'))
accepted(
  await governance(platform, 'set_status', {
    institutionId: tenant,
    status: 'suspended',
    reason: 'Synthetic review',
  }),
  'Suspend tenant',
)
denied(await report(admin, 'options'), [403], 'Suspension blocks existing sessions')
const details = accepted(
  await governance(platform, 'institution', { institutionId: tenant }),
  'Read governance history',
)
assert.equal(details.governance[0].reason, 'Synthetic review')
assert.equal(details.complaintsLast30Days, null)
accepted(
  await governance(platform, 'set_status', {
    institutionId: tenant,
    status: 'active',
    reason: 'Synthetic reactivation',
  }),
  'Reactivate tenant',
)
accepted(await report(admin, 'options'), 'Reactivation restores authorized access')
localSql(
  `select app_private.manage_platform_grant(${actor(backup)},${actor(platform)},'revoke','Synthetic access revoked')`,
)
denied(await governance(platform, 'overview'), [403], 'Revoked platform grant blocks valid token')
accepted(await governance(backup, 'overview'), 'Verified backup retains authorization')
console.log(
  'PASS real Auth/PostgREST AAL2, tenant report isolation, export structure, settings audit, suspension/reactivation and platform grant revocation',
)
