begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email,email_confirmed_at)
select ('10000000-0000-0000-0000-00000000000'||n)::uuid,'report'||n||'@example.test',now() from generate_series(1,5) n;
insert into auth.sessions(id,user_id,not_after)
select replace(id::text,'10000000','20000000')::uuid,id,now()+interval '1 day' from auth.users
where id::text like '10000000-0000-0000-0000-00000000000%';
insert into public.institutions(id,code,name,status) values
 ('30000000-0000-0000-0000-000000000001','REP-A','Reporting A','active'),
 ('30000000-0000-0000-0000-000000000002','REP-B','Reporting B','active');
insert into public.institution_settings(institution_id,timezone,retention_days) values
 ('30000000-0000-0000-0000-000000000001','America/New_York',10);
insert into public.institution_memberships(id,institution_id,user_id,status) values
 ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active'),
 ('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','active'),
 ('40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','active');
insert into public.membership_roles(institution_id,membership_id,role_id)
select m.institution_id,m.id,r.id from public.institution_memberships m join public.roles r
on r.code=case right(m.id::text,1) when '3' then 'officer' else 'institution-admin' end
where m.id::text like '40000000-0000-0000-0000-00000000000%';
insert into app_private.platform_admins(user_id) values('10000000-0000-0000-0000-000000000004');
insert into public.organization_units(id,institution_id,name,unit_type) values
 ('50000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','=unsafe','department');
insert into app_private.complaints(id,institution_id,category_id,organization_unit_id,tracking_reference,title,description,confidential,
  suggested_priority,effective_priority,status,resolution_cycle,created_at,closed_at)
select ('60000000-0000-0000-0000-00000000000'||n)::uuid,u.institution_id,
  (select category.id from app_private.complaint_categories category where category.institution_id=u.institution_id limit 1),
  u.id,'SR-'||lpad(n::text,20,'0'),'Synthetic title','Private body fixture',n=7,'normal','normal',
  case n when 1 then 'closed' when 8 then 'closed' when 2 then 'resolution_submitted' when 3 then 'reopened' else 'submitted' end,
  case when n in (3,8) then 2 else 1 end,
  case n when 6 then '2026-06-01 03:59:59+00'::timestamptz else '2026-06-01 04:00:00+00'::timestamptz end,
  case when n in (1,8) then '2026-06-01 08:00:00+00'::timestamptz end
from public.organization_units u cross join generate_series(1,8) n where u.id='50000000-0000-0000-0000-000000000001';
insert into app_private.complaint_status_events(institution_id,complaint_id,actor_id,actor_role,action,from_status,to_status,resolution_cycle,created_at)
values('30000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000008',
  '10000000-0000-0000-0000-000000000001','institution_admin','decide_complaint_reopening','closed','reopened',1,'2026-06-01 06:00:00+00');
insert into app_private.sla_policies(id,institution_id,version,timezone,working_days,opens,closes,priority_minutes,warning_minutes,escalation_minutes,recommendation)
values('70000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',1,'UTC','{1,2,3,4,5}','09:00','17:00','{"normal":60}',0,0,'notify_admin');
insert into app_private.complaint_deadlines(institution_id,complaint_id,policy_id,cycle,priority,started_at,warning_at,due_at,escalation_at)
values('30000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001',
  1,'normal','2026-06-01 04:00+00','2026-06-01 08:00+00','2026-06-01 09:00+00','2026-06-01 09:00+00');

create function pg_temp.reporting_claims(n integer, aal text) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object(
 'sub','10000000-0000-0000-0000-00000000000'||n,'session_id','20000000-0000-0000-0000-00000000000'||n,
 'role','authenticated','aal',aal)::text,true);
$$;
create function pg_temp.report(filters jsonb default '{"from":"2026-06-01","to":"2026-06-02"}') returns jsonb
language sql as $$ select public.institution_management('analytics',
 jsonb_build_object('institutionId','30000000-0000-0000-0000-000000000001','filters',filters)); $$;
set local role service_role;
select lives_ok('select public.record_complaint_worker_run(false)','Worker can record failure');
reset role;
set local role authenticated;
do $$begin perform pg_temp.reporting_claims(1,'aal1'); end$$;
select throws_ok('select pg_temp.report()','42501',null,'AAL1 cannot report');
do $$begin perform pg_temp.reporting_claims(2,'aal2'); end$$;
select throws_ok('select pg_temp.report()','42501',null,'Cross-tenant analytics denied');
select throws_ok($q$select public.institution_management('export','{"institutionId":"30000000-0000-0000-0000-000000000001","format":"csv"}')$q$,
 '42501',null,'Cross-tenant export denied');
do $$begin perform pg_temp.reporting_claims(3,'aal2'); end$$;
select throws_ok('select pg_temp.report()','42501',null,'Officer reporting denied');
select throws_ok($q$select public.institution_management('legal_hold','{"institutionId":"30000000-0000-0000-0000-000000000001"}')$q$,
 '42501',null,'Officer may not alter retention');
do $$begin perform pg_temp.reporting_claims(1,'aal2'); end$$;
select is((pg_temp.report()->'metrics'->>'total')::integer,6,'Local midnight and confidentiality delimit the cohort');
select is((pg_temp.report()->'metrics'->>'resolution_submitted')::integer,1,'Proposed resolution is a separate state');
select is((pg_temp.report()->'metrics'->>'closed')::integer,2,'Official closure counted separately');
select is((pg_temp.report()->'metrics'->>'reopened')::integer,2,'Reopened cycles count once per complaint');
select is((pg_temp.report()->'metrics'->>'sla_compliance_percent')::numeric,100.00::numeric,'SLA uses closed cases with deadlines');
select is((pg_temp.report()->'metrics'->>'average_resolution_hours')::numeric,3.00::numeric,'Cycle averages use reopening time even without SLA');
select is((pg_temp.report('{"from":"2026-06-01","to":"2026-06-02","sla":"met"}')->'metrics'->>'total')::integer,1,'SLA status filter applied');
select is(jsonb_array_length(pg_temp.report('{"from":"2026-06-01","to":"2026-06-02","status":"closed"}')->'groups'),0,'Small groups suppressed');
select is((pg_temp.report('{"from":"2026-05-01","to":"2026-05-02"}')->'metrics'->>'total')::integer,0,'Empty cohorts return zero counts');
select throws_ok($q$select pg_temp.report('{"from":"2022-01-01","to":"2026-06-02"}')$q$,'22023',null,'Overlong time range rejected');
select ok((public.institution_management('export','{"institutionId":"30000000-0000-0000-0000-000000000001","format":"csv","filters":{"from":"2026-06-01","to":"2026-06-02"}}')->>'content') like ('%'||chr(39)||'=unsafe%'), 'Spreadsheet formulas are neutralized');
select ok((public.institution_management('export','{"institutionId":"30000000-0000-0000-0000-000000000001","format":"pdf","filters":{"from":"2026-06-01","to":"2026-06-02"}}')->>'content') like '%PDF-1.4%', 'PDF generated server-side');
select lives_ok($q$select public.institution_management('legal_hold','{"institutionId":"30000000-0000-0000-0000-000000000001","id":"60000000-0000-0000-0000-000000000001","active":true,"reason":"Legal review"}')$q$,'AAL2 administrator places a legal hold');
select is(public.institution_management('retention','{"institutionId":"30000000-0000-0000-0000-000000000001"}')->0->>'held','true','Held record flagged in retention review');
select throws_ok('select * from app_private.management_audit','42501',null,'Audit table inaccessible to client');
select throws_ok($q$select public.platform_governance('overview')$q$,'42501',null,'Tenant AAL2 does not confer platform privileges');
do $$begin perform pg_temp.reporting_claims(4,'aal1'); end$$;
select throws_ok($q$select public.platform_governance('overview')$q$,'42501',null,'Platform AAL1 denied');
do $$begin perform pg_temp.reporting_claims(4,'aal2'); end$$;
select throws_ok('select public.record_complaint_worker_run(true)','42501',null,'Browser cannot modify worker health');
select is((public.platform_governance('overview')->'operations'->>'workerConsecutiveFailures')::integer,1,
 'Platform overview shows observed worker failure counts');
select is((public.platform_governance('overview')->'institutions'->>'total')::integer,2,'Authorized platform aggregate');
select throws_ok($q$select public.platform_governance('set_status','{"institutionId":"30000000-0000-0000-0000-000000000001","status":"suspended"}')$q$,'22023',null,'Governance changes require a reason');
select lives_ok($q$select public.platform_governance('set_status','{"institutionId":"30000000-0000-0000-0000-000000000001","status":"suspended","reason":"Policy review"}')$q$,'Platform administrator suspends institution');
do $$begin perform pg_temp.reporting_claims(1,'aal2'); end$$;
select throws_ok('select pg_temp.report()','42501',null,'Suspension denies reporting with an existing session');
do $$begin perform pg_temp.reporting_claims(4,'aal2'); end$$;
select lives_ok($q$select public.platform_governance('set_status','{"institutionId":"30000000-0000-0000-0000-000000000001","status":"active","reason":"Review complete"}')$q$,'Platform administrator reactivates institution');
reset role;
select throws_ok($q$select app_private.manage_platform_grant('10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004','revoke','final administrator test')$q$,
 '22023',null,'Operator cannot revoke the final eligible platform grant');
select throws_ok('delete from public.institution_status_events','42501',null,'Governance events are immutable');
update app_private.platform_admins set revoked_at=now() where user_id='10000000-0000-0000-0000-000000000004';
set local role authenticated;
select throws_ok($q$select public.platform_governance('overview')$q$,'42501',null,'Revoked grant denies existing platform session');
reset role;
select * from finish();
rollback;
