begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(12);
select is(
  app_private.sla_business_add('2026-03-06 21:00:00+00',120,'America/New_York',
    array[1,2,3,4,5]::smallint[],'09:00','17:00',array['2026-03-09']::date[]),
  '2026-03-10 14:00:00+00'::timestamptz,'Deadline skips weekend and holiday across DST');
select is(
  app_private.sla_business_add('2026-03-09 02:00:00+00',60,'Africa/Lagos',
    array[1,2,3,4,5]::smallint[],'09:00','17:00',array[]::date[]),
  '2026-03-09 09:00:00+00'::timestamptz,'Work outside business hours starts at local opening');
select ok(not has_function_privilege('anon','public.complaint_services(text,jsonb)','execute'),'Anonymous users cannot call complaint services');
select ok(not has_function_privilege('authenticated','public.process_complaint_services()','execute'),'Browser cannot start maintenance worker');
select ok(not has_function_privilege('authenticated','public.complaint_notification_delivery(uuid,text,uuid)','execute'),'Browser cannot claim delivery');
select ok(not has_table_privilege('authenticated','app_private.complaint_attachments','select'),'Browser cannot read private attachment keys');
select ok(not has_table_privilege('authenticated','app_private.notifications','select'),'Browser cannot read direct notification rows');
select ok(not has_table_privilege('service_role','app_private.notification_deliveries','update'),'Worker uses restricted RPC for state changes');
select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='app_private' and c.relrowsecurity and c.relname in
  ('complaint_attachments','sla_policies','complaint_deadlines','sla_escalations','notifications','notification_preferences','notification_deliveries')),
  7::bigint,'All service tables enable RLS');
select ok(not has_function_privilege('authenticated','app_private.notification_event_allowed(uuid,uuid,uuid,text)','execute'),
  'Browser cannot probe invitation event eligibility directly');
select ok(not app_private.notification_event_allowed(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'staff_invited'),
  'Unknown invitation events are hidden');
create function pg_temp.application_storage_buckets_absent() returns boolean language plpgsql as $$
declare absent boolean;
begin
  if to_regclass('storage.buckets') is null then
    return true;
  end if;
  execute 'select not exists(select 1 from storage.buckets where id in ($1,$2))'
    into absent using 'complaint-attachments','institution-verification';
  return absent;
end; $$;
select ok(pg_temp.application_storage_buckets_absent()
  and not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and policyname='complaint_objects_fail_closed'),
  'Fresh initial migrations do not provision application buckets or a managed object policy');
select * from finish();
rollback;
