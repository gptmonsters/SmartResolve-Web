-- Narrow browser-facing API. Base-table RLS and RPC authorization still apply.
create schema institution_api;
revoke all on schema institution_api from public;
grant usage on schema institution_api to anon, authenticated;

create function institution_api.onboarding_request(operation text, data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic select public.onboarding_request(operation, data); end;
revoke all on function institution_api.onboarding_request(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function institution_api.onboarding_request(text, jsonb) to anon, authenticated;

create function institution_api.complaint_request(operation text, data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic select public.complaint_request(operation, data); end;
revoke all on function institution_api.complaint_request(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function institution_api.complaint_request(text, jsonb) to authenticated;

create function institution_api.complaint_services(operation text, data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic select public.complaint_services(operation, data); end;
revoke all on function institution_api.complaint_services(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function institution_api.complaint_services(text, jsonb) to authenticated;

create function institution_api.institution_management(operation text, data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic select public.institution_management(operation, data); end;
revoke all on function institution_api.institution_management(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function institution_api.institution_management(text, jsonb) to authenticated;

create function institution_api.platform_governance(operation text, data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic select public.platform_governance(operation, data); end;
revoke all on function institution_api.platform_governance(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function institution_api.platform_governance(text, jsonb) to authenticated;

create view institution_api.institutions with (security_invoker = true) as
  select id, code, name from public.institutions;
revoke all on institution_api.institutions from public, anon, authenticated, service_role;
grant select on institution_api.institutions to authenticated;

create view institution_api.student_records with (security_invoker = true) as
  select id, institution_id, display_name, admission_number, record_status, membership_id from public.student_records;
revoke all on institution_api.student_records from public, anon, authenticated, service_role;
grant select on institution_api.student_records to authenticated;

create view institution_api.institution_memberships with (security_invoker = true) as
  select id, institution_id, user_id, organization_unit_id, status from public.institution_memberships;
revoke all on institution_api.institution_memberships from public, anon, authenticated, service_role;
grant select on institution_api.institution_memberships to authenticated;

create view institution_api.organization_units with (security_invoker = true) as
  select id, institution_id, name, active, unit_type from public.organization_units;
revoke all on institution_api.organization_units from public, anon, authenticated, service_role;
grant select on institution_api.organization_units to authenticated;

grant insert (institution_id, name, unit_type) on institution_api.organization_units to authenticated;
notify pgrst, 'reload schema';
