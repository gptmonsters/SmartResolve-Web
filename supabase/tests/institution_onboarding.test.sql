begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

select ok((select count(*) = 9 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='app_private' and c.relrowsecurity and c.relname in (
    'application_keys','institution_applications','application_reviews','verification_documents',
    'onboarding_invitations','onboarding_audit','onboarding_outbox','onboarding_batches','onboarding_rate'
  )), 'All nine onboarding tables are RLS-protected');
select ok(not has_table_privilege('authenticated','app_private.institution_applications','select'),'Application records have no client grant');
select ok(not has_table_privilege('authenticated','app_private.onboarding_invitations','select'),'Invitation records have no client grant');
select ok(not has_table_privilege('authenticated','app_private.onboarding_outbox','select'),'Outbox records have no client grant');
select ok(not has_column_privilege('authenticated','public.student_records','intended_email','select'),'Roster recipient email remains private');
select ok(not has_function_privilege('authenticated','public.onboarding_mail(uuid,uuid)','execute'),'Authenticated users cannot claim email jobs');
select ok(has_function_privilege('service_role','public.onboarding_mail(uuid,uuid)','execute'),'The mail service can claim and acknowledge jobs');
select ok(not has_function_privilege('anon','public.review_verification_documents(uuid,uuid)','execute'),'Anonymous users cannot access verification documents');
select is((select array_agg(r.code order by r.code) from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
  join public.roles r on r.id=rp.role_id where p.code='onboarding.manage'),array['institution-admin'],'Onboarding permission belongs only to institution administrators');

set local role anon;
select is(public.onboarding_request('track','{"token":"invalid"}'),'{"status":null}'::jsonb,'Public tracking returns status only');
select throws_ok($q$select public.onboarding_request('apply','{}')$q$,'42501',null,'Application submission needs a verified session');
select throws_ok($q$select public.onboarding_request('review_queue','{}')$q$,'42501',null,'Anonymous users cannot review applications');
reset role;
select * from finish();
rollback;
