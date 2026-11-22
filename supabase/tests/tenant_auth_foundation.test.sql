begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
 ('10000000-0000-0000-0000-000000000001', 'student-a@example.test', now()),
 ('10000000-0000-0000-0000-000000000002', 'student-b@example.test', now()),
 ('10000000-0000-0000-0000-000000000003', 'officer@example.test', now()),
 ('10000000-0000-0000-0000-000000000004', 'admin@example.test', now()),
 ('10000000-0000-0000-0000-000000000005', 'platform@example.test', now()),
 ('10000000-0000-0000-0000-000000000006', 'unverified@example.test', null);

insert into auth.sessions (id, user_id, not_after)
select ('20000000-0000-0000-0000-' || right(id::text, 12))::uuid, id, now() + interval '1 day'
from auth.users where id::text like '10000000-0000-0000-0000-%';

insert into public.institutions (id, code, name, status) values
 ('30000000-0000-0000-0000-000000000001', 'SCHOOL-A', 'Institution A', 'active'),
 ('30000000-0000-0000-0000-000000000002', 'SCHOOL-B', 'Institution B', 'active');

insert into public.institution_memberships (id, institution_id, user_id, status)
select ('40000000-0000-0000-0000-' || right(id::text, 12))::uuid,
  case when right(id::text, 1) = '2' then '30000000-0000-0000-0000-000000000002'::uuid
       else '30000000-0000-0000-0000-000000000001'::uuid end, id, 'active'
from auth.users where right(id::text, 1) in ('1','2','3','4','6')
  and id::text like '10000000-0000-0000-0000-%';

-- The officer also belongs to B, with student permissions in that tenant only.
insert into public.institution_memberships (id, institution_id, user_id, status)
values ('40000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003', 'active');

insert into public.membership_roles (institution_id, membership_id, role_id)
select m.institution_id, m.id, r.id from public.institution_memberships m join public.roles r on
 r.code = case right(m.id::text, 1) when '3' then 'officer' when '4' then 'institution-admin' else 'student' end
where m.id::text like '40000000-0000-0000-0000-%';

insert into public.profiles (user_id, display_name) values
 ('10000000-0000-0000-0000-000000000001', 'Student A'),
 ('10000000-0000-0000-0000-000000000002', 'Student B');

insert into app_private.platform_admins (user_id) values ('10000000-0000-0000-0000-000000000005');

insert into public.organization_units (id, institution_id, name, unit_type) values
 ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Faculty A', 'faculty'),
 ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'School B', 'school');

insert into public.student_records (institution_id, membership_id, admission_number, display_name) values
 ('30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '00023', 'Student A'),
 ('30000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '00023', 'Student B'),
 ('30000000-0000-0000-0000-000000000001', null, '00099', 'Other student at A');

select is((select count(*) from public.student_records where admission_number = '00023'), 2::bigint,
  'Same admission number is valid in different institutions and leading zeros survive');
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public','app_private') and c.relrowsecurity and c.relname in (
   'institutions','institution_settings','institution_status_events','organization_units','profiles',
   'institution_memberships','student_records','roles','permissions','role_permissions','membership_roles','platform_admins'
  )), 12::bigint, 'All application tables have RLS');

-- Test utility only. The transaction rolls back the helper and all fixture data.
create function pg_temp.claims(account int, assurance text default 'aal1', session_account int default null)
returns void language sql as $$
 select set_config('request.jwt.claims', jsonb_build_object(
  'sub', '10000000-0000-0000-0000-' || lpad(account::text, 12, '0'),
  'session_id', '20000000-0000-0000-0000-' || lpad(coalesce(session_account, account)::text, 12, '0'),
  'role', 'authenticated', 'aal', assurance,
  'app_metadata', jsonb_build_object('role', 'platform-admin')
 )::text, true);
$$;

set local role anon;
select throws_ok('select * from public.institutions', '42501', null, 'Anonymous tenant reads denied');
select throws_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 '42501', null, 'Anonymous platform RPC denied');
reset role;

set local role authenticated;
do $$ begin perform pg_temp.claims(1); end $$;
select is((select array_agg(code) from public.institutions), array['SCHOOL-A'], 'Student sees own tenant only');
select is((select array_agg(display_name) from public.student_records), array['Student A'], 'Student sees own record only');
select is((select array_agg(display_name) from public.profiles), array['Student A'], 'Student sees own profile only');
select lives_ok($q$update public.profiles set display_name = 'Updated Student A'$q$, 'Student may edit their profile');
select throws_ok($q$insert into public.student_records (institution_id, admission_number, display_name)
 values ('30000000-0000-0000-0000-000000000001','00025','Unauthorized')$q$,'42501',null,
 'Student cannot create records in their own tenant');
select throws_ok($q$insert into public.membership_roles (institution_id, membership_id, role_id)
 select '30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',id
 from public.roles where code = 'institution-admin'$q$,'42501',null,'Student cannot escalate role');
select throws_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 '42501',null,'A forged platform role in JWT metadata grants nothing');

do $$ begin perform pg_temp.claims(2); end $$;
select is((select array_agg(code) from public.institutions), array['SCHOOL-B'], 'Student B sees only institution B');
select is((select array_agg(display_name) from public.student_records), array['Student B'], 'Student B sees only own record');

do $$ begin perform pg_temp.claims(3); end $$;
select is((select array_agg(code order by code) from public.institutions), array['SCHOOL-A','SCHOOL-B'],
 'One sign-in can have two active memberships');
select is((select count(*) from public.student_records), 0::bigint, 'Officer cannot browse the student directory');
select is((select count(*) from public.membership_roles), 2::bigint, 'Officer sees only their own grants across tenants');

do $$ begin perform pg_temp.claims(4); end $$;
select is((select count(*) from public.student_records), 0::bigint, 'Admin at aal1 cannot read student directory');
select throws_ok($q$insert into public.organization_units (institution_id,name,unit_type)
 values ('30000000-0000-0000-0000-000000000001','Denied','faculty')$q$,'42501',null,'Admin at aal1 cannot create units');

do $$ begin perform pg_temp.claims(4, 'aal2'); end $$;
select is((select count(*) from public.student_records), 2::bigint, 'Admin at aal2 sees only tenant A student records');
select is((select count(*) from public.institution_memberships), 4::bigint, 'Admin at aal2 sees tenant A memberships only');
select lives_ok($q$insert into public.student_records (institution_id,admission_number,display_name)
 values ('30000000-0000-0000-0000-000000000001','00026','Allowed')$q$,'Admin at aal2 can create a record in A');
select throws_ok($q$insert into public.student_records (institution_id,admission_number,display_name)
 values ('30000000-0000-0000-0000-000000000002','00027','Denied')$q$,'42501',null,'Spoofed tenant B insert denied');
with changed as (update public.student_records set display_name = 'Denied'
 where institution_id = '30000000-0000-0000-0000-000000000002' returning id)
select is((select count(*) from changed),
 0::bigint,'Cross-tenant update changes zero rows');
select throws_ok($q$delete from public.student_records where institution_id = '30000000-0000-0000-0000-000000000002'$q$,
 '42501',null,'Cross-tenant delete denied');
select throws_ok($q$update public.student_records set institution_id = '30000000-0000-0000-0000-000000000002'$q$,
 '42501',null,'Client cannot move a record across tenants');
select throws_ok($q$insert into public.student_records (institution_id,admission_number,display_name,organization_unit_id)
 values ('30000000-0000-0000-0000-000000000001','00028','Denied','50000000-0000-0000-0000-000000000002')$q$,
 '23503',null,'Composite FKs reject cross-tenant unit references');
select throws_ok($q$insert into public.organization_units (institution_id,parent_id,name,unit_type)
 values ('30000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002','Denied','class')$q$,
 '23503',null,'Organization tree rejects a parent in another institution');
select throws_ok($q$insert into public.student_records (institution_id,admission_number,display_name)
 values ('30000000-0000-0000-0000-000000000001',' 00023 ','Duplicate')$q$,'23505',null,
 'Normalized admission numbers must be unique within a tenant');
select throws_ok($q$update public.student_records set membership_id = '40000000-0000-0000-0000-000000000004'$q$,
 '42501',null,'Admin cannot bypass trusted student activation by editing membership links');
select throws_ok($q$update public.institution_memberships set status = 'active'$q$,
 '42501',null,'Admin cannot mutate memberships through the table');
select throws_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 '42501',null,'Institution Admin at aal2 cannot act as platform admin');

do $$ begin perform pg_temp.claims(5); end $$;
select throws_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 '42501',null,'Platform grant requires aal2');
do $$ begin perform pg_temp.claims(5, 'aal2'); end $$;
select throws_ok('select * from app_private.platform_admins', '42501', null, 'Platform grants remain private');
select is((select count(*) from public.student_records),0::bigint,'Platform admin cannot directly browse student data');
select lives_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 'Platform admin at aal2 suspends an active tenant');
select is((select count(*) from public.institutions),0::bigint,'Platform grant does not confer tenant membership');

do $$ begin perform pg_temp.claims(1); end $$;
select is((select count(*) from public.student_records),0::bigint,'Institution suspension blocks existing student session');
do $$ begin perform pg_temp.claims(4,'aal2'); end $$;
select is((select count(*) from public.student_records),0::bigint,'Institution suspension blocks existing admin session');
do $$ begin perform pg_temp.claims(5,'aal2'); end $$;
select lives_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','active','test')$q$,
 'Platform admin can reactivate suspended tenant');
reset role;

select is((select count(*) from public.institution_status_events where actor_user_id =
 '10000000-0000-0000-0000-000000000005'),2::bigint,'Both platform mutations have audit events');

update public.institution_memberships set status = 'suspended' where id = '40000000-0000-0000-0000-000000000001';
delete from public.membership_roles where membership_id = '40000000-0000-0000-0000-000000000004';
update app_private.platform_admins set revoked_at = now() where user_id = '10000000-0000-0000-0000-000000000005';

set local role authenticated;
do $$ begin perform pg_temp.claims(1); end $$;
select is((select count(*) from public.institutions),0::bigint,'Suspended membership blocks existing session');
do $$ begin perform pg_temp.claims(4,'aal2'); end $$;
select is((select count(*) from public.student_records),0::bigint,'Revoked role blocks existing aal2 session');
do $$ begin perform pg_temp.claims(5,'aal2'); end $$;
select throws_ok($q$select public.set_institution_status('30000000-0000-0000-0000-000000000001','suspended','test')$q$,
 '42501',null,'Revoked platform grant immediately blocks privileged RPC');
do $$ begin perform pg_temp.claims(6); end $$;
select is((select count(*) from public.institutions),0::bigint,'Unverified email blocks otherwise active membership');
do $$ begin perform pg_temp.claims(2,'aal1',1); end $$;
select is((select count(*) from public.institutions),0::bigint,'Session belonging to a different user is denied');
do $$ begin perform set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000002","session_id":"invalid","role":"authenticated"}', true); end $$;
select is((select count(*) from public.institutions),0::bigint,'Malformed session identifier denies access');
reset role;

update auth.users set banned_until = now() + interval '1 day' where id = '10000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$ begin perform pg_temp.claims(2); end $$;
select is((select count(*) from public.institutions),0::bigint,'Account ban blocks a current session');
reset role;
update auth.users set banned_until = null where id = '10000000-0000-0000-0000-000000000002';
update auth.sessions set not_after = now() - interval '1 minute'
  where id = '20000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$ begin perform pg_temp.claims(2); end $$;
select is((select count(*) from public.institutions),0::bigint,'Expired session blocks an otherwise verified user');
reset role;
delete from auth.sessions where id = '20000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$ begin perform pg_temp.claims(2); end $$;
select is((select count(*) from public.institutions),0::bigint,'Deleted session blocks an existing JWT');
reset role;

select * from finish();
rollback;
