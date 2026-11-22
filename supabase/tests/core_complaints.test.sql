begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

select ok((select count(*)=11 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='app_private' and c.relrowsecurity and c.relname in (
    'complaint_categories','complaints','complaint_identities','complaint_assignments','complaint_status_events',
    'complaint_messages','complaint_internal_notes','complaint_resolutions','complaint_feedback',
    'reopening_requests','complaint_identity_grants'
  )), 'All core tables have RLS and live in the private schema');
select ok(not has_schema_privilege('authenticated','app_private','usage'),'Private schema cannot be queried by authenticated clients');
select ok(not has_table_privilege('authenticated','app_private.complaint_identities','select'),'Identity rows have no authenticated read grant');
select ok(not has_table_privilege('service_role','app_private.complaint_identities','select'),'Service API role cannot directly read identity rows');
select ok(not has_table_privilege('authenticated','app_private.complaint_status_events','update'),'Authenticated users cannot update audit history');
select ok(not has_table_privilege('authenticated','app_private.complaint_status_events','delete'),'Authenticated users cannot delete audit history');
select ok(not has_table_privilege('authenticated','app_private.complaint_identity_grants','insert'),'Clients cannot provision reveal permission');
select ok(not has_function_privilege('anon','public.complaint_request(text,jsonb)','execute'),'Anonymous clients cannot call complaint operations');
select ok(not has_function_privilege('authenticated','app_private.complaint_visible(uuid,uuid,uuid,boolean,boolean,boolean)','execute'),'Visibility helper cannot be called by clients');
select ok(not has_function_privilege('service_role','public.complaint_request(text,jsonb)','execute'),'Complaint operations require a user JWT role');
select ok(exists(select 1 from pg_trigger where tgrelid='app_private.complaint_status_events'::regclass
  and tgname='complaint_events_append_only' and tgenabled='O'),'Audit history rejects update and delete through a trigger');
select is((select array_agg(r.code order by r.code) from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
  join public.roles r on r.id=rp.role_id where p.code='complaints.manage'), array['institution-admin'],
  'Only the institution admin role can manage complaints');
select is((select requires_mfa from public.roles where code='institution-admin'), true,'Complaint admins are subject to MFA');

set local role anon;
select throws_ok($q$select public.complaint_request('list','{}')$q$,'42501',null,'Anonymous complaint read denied');
reset role;
set local role authenticated;
select throws_ok($q$select public.complaint_request('submit_complaint','{}')$q$,'42501',null,'An authenticated database role without a verified session cannot submit');
reset role;
select * from finish();
rollback;
