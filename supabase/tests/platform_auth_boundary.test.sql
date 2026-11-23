begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select ok(not has_schema_privilege('anon','platform_api','usage'),'Anonymous caller has no platform schema access');
select ok(not has_function_privilege('authenticated','app_private.finish_initial_platform_admin(uuid,text)','execute'),'Browser cannot finish provisioning');
select ok(not has_function_privilege('service_role','app_private.prepare_initial_platform_admin(uuid)','execute'),'API service role cannot stage provisioning');
insert into auth.users(id,email,email_confirmed_at,encrypted_password) values
 ('82000000-0000-0000-0000-000000000001','candidate@example.test',now(),'synthetic-no-password-known'),
 ('82000000-0000-0000-0000-000000000002','ordinary@example.test',now(),'synthetic-no-password-known');
insert into auth.sessions(id,user_id,not_after,aal) values
 ('83000000-0000-0000-0000-000000000001','82000000-0000-0000-0000-000000000001',now()+interval '1 hour','aal1'),
 ('83000000-0000-0000-0000-000000000002','82000000-0000-0000-0000-000000000002',now()+interval '1 hour','aal1');
select lives_ok($q$select app_private.prepare_initial_platform_admin('82000000-0000-0000-0000-000000000001')$q$,'Operator stages candidate');
select throws_ok($q$select app_private.prepare_initial_platform_admin('82000000-0000-0000-0000-000000000001')$q$,
 '22023',null,'Bootstrap staging cannot be replayed');
select throws_ok($q$select app_private.finish_initial_platform_admin('82000000-0000-0000-0000-000000000001','synthetic approval')$q$,
 '22023',null,'Cannot finish without TOTP');
create function pg_temp.platform_claims(account text, assurance text) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object('sub','82000000-0000-0000-0000-00000000000'||account,
 'session_id','83000000-0000-0000-0000-00000000000'||account,'role','authenticated','aal',assurance)::text,true);
$$;
set local role authenticated;
do $$begin perform pg_temp.platform_claims('2','aal1'); end$$;
select is(platform_api.entry_state(),'denied','Ordinary account is denied');
do $$begin perform pg_temp.platform_claims('1','aal1'); end$$;
select is(platform_api.entry_state(),'setup_pending','Candidate can enroll but remains unprivileged');
select throws_ok('select platform_api.open_console()','42501',null,'Pending setup cannot read the overview');
reset role;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('84000000-0000-0000-0000-000000000001','82000000-0000-0000-0000-000000000001','totp','verified',now(),now());
select lives_ok($q$select app_private.finish_initial_platform_admin('82000000-0000-0000-0000-000000000001','synthetic approval')$q$,'Operator promotes verified candidate');
select throws_ok($q$select app_private.finish_initial_platform_admin('82000000-0000-0000-0000-000000000001','replay')$q$,
 '22023',null,'Bootstrap completion cannot be replayed');
set local role authenticated;
do $$begin perform pg_temp.platform_claims('1','aal2'); end$$;
select is(platform_api.entry_state(),'mfa_required','AAL2 JWT alone cannot substitute for a live verified factor/session');
reset role;
update auth.sessions set aal='aal2',factor_id='84000000-0000-0000-0000-000000000001'
 where id='83000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(platform_api.entry_state(),'authorized','AAL2 plus verified TOTP and live grant unlocks console');
select lives_ok('select platform_api.open_console()','Authorized aggregate works');
select lives_ok('select platform_api.open_console()','Refreshing overview works');
reset role;
select is((select count(*) from app_private.platform_console_audit),1::bigint,'One audit event per opening session');
select throws_ok('delete from app_private.platform_console_audit','42501',null,'Console audit history is immutable');
update auth.sessions set not_after=now()-interval '1 minute' where id='83000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(platform_api.entry_state(),'denied','Expired session loses platform access');
select throws_ok('select platform_api.open_console()','42501',null,'Expired session cannot read dashboard');
reset role;
select * from finish();
rollback;
