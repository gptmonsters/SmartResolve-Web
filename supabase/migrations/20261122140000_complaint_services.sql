create table app_private.complaint_attachments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  uploaded_by uuid not null references auth.users(id),
  object_key uuid not null unique default gen_random_uuid(),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  bytes integer not null check (bytes between 1 and 5242880),
  state text not null default 'reserved' check (state in ('reserved','quarantined','rejected','clean','pending_delete')),
  expires_at timestamptz not null default now()+interval '15 minutes',
  retain_until timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id)
);
create index complaint_attachments_case on app_private.complaint_attachments(institution_id,complaint_id,state);
create index complaint_attachments_retention on app_private.complaint_attachments(retain_until);
do $$
declare compatible boolean;
begin
  if to_regclass('storage.buckets') is not null then
    execute $sql$insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values('complaint-attachments','complaint-attachments',false,5242880,array['application/pdf','image/jpeg','image/png','image/webp'])
      on conflict(id) do nothing$sql$;
    execute $sql$select exists(select 1 from storage.buckets where id='complaint-attachments' and public=false
      and file_size_limit=5242880 and allowed_mime_types=array['application/pdf','image/jpeg','image/png','image/webp'])$sql$ into compatible;
    if not compatible then raise exception 'Conflict with existing complaint attachment bucket'; end if;
    -- Restrictive policy also blocks access if an unrelated permissive policy is added.
    execute $sql$create policy complaint_objects_fail_closed on storage.objects as restrictive
      for all to anon, authenticated using (bucket_id <> 'complaint-attachments')
      with check (bucket_id <> 'complaint-attachments')$sql$;
  end if;
end; $$;

create table app_private.sla_policies (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  version integer not null check(version>0),
  timezone text not null,
  working_days smallint[] not null,
  opens time not null,
  closes time not null,
  holidays date[] not null default '{}',
  priority_minutes jsonb not null,
  category_minutes jsonb not null default '{}',
  warning_minutes integer not null check (warning_minutes between 0 and 10080),
  escalation_minutes integer not null check (escalation_minutes between 0 and 10080),
  recommendation text not null check (recommendation in ('notify_admin','review_reassignment')),
  author uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(institution_id,id),
  unique(institution_id,version),
  check(cardinality(working_days) between 1 and 7 and working_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  check(closes-opens>=interval '1 hour' and cardinality(holidays)<=366)
);
create table app_private.complaint_deadlines (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  policy_id uuid not null,
  cycle integer not null check(cycle>0),
  priority text not null check(priority in ('low','normal','high','urgent')),
  started_at timestamptz not null,
  warning_at timestamptz not null,
  due_at timestamptz not null,
  escalation_at timestamptz not null,
  replaced_at timestamptz,
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id),
  foreign key(institution_id,policy_id) references app_private.sla_policies(institution_id,id),
  unique(institution_id,complaint_id,id),
  check(started_at<=warning_at and warning_at<=due_at and due_at<=escalation_at)
);
create unique index complaint_deadline_current on app_private.complaint_deadlines(institution_id,complaint_id) where replaced_at is null;
create index complaint_deadline_scan on app_private.complaint_deadlines(warning_at) where replaced_at is null;
create table app_private.sla_escalations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  deadline_id uuid not null,
  kind text not null check(kind in ('warning','overdue','escalated')),
  recommendation text,
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id,deadline_id) references app_private.complaint_deadlines(institution_id,complaint_id,id),
  unique(deadline_id,kind)
);
create index sla_escalations_tenant on app_private.sla_escalations(institution_id,created_at desc);

create table app_private.notification_preferences (
  user_id uuid primary key references auth.users(id),
  in_app boolean not null default true,
  email boolean not null default false
);
create table app_private.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id),
  institution_id uuid references public.institutions(id),
  complaint_id uuid,
  scope text not null check(scope in ('account','student','officer','admin')),
  event_key uuid not null,
  kind text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique(event_key,recipient_id,scope),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id),
  check((scope='account' and complaint_id is null) or (scope<>'account' and institution_id is not null and complaint_id is not null))
);
create index notifications_inbox on app_private.notifications(recipient_id,created_at desc,id);
create index notifications_unread on app_private.notifications(recipient_id) where read_at is null;
create table app_private.notification_deliveries (
  notification_id uuid primary key references app_private.notifications(id),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  leased_until timestamptz,
  state text not null default 'queued' check(state in ('queued','sent','failed','cancelled')),
  sent_at timestamptz,
  last_error text check(last_error in ('transport_error','lease_expired'))
);
create index notification_delivery_queue on app_private.notification_deliveries(next_attempt_at) where state='queued';

insert into public.permissions(code) values('sla.manage');
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r,public.permissions p where r.code='institution-admin' and p.code='sla.manage';

create function app_private.sla_business_add(start_at timestamptz, minutes integer, zone text, workdays smallint[],
  opening time, closing time, excluded date[]) returns timestamptz
language plpgsql stable set search_path='' as $$
declare
  date_local date := (start_at at time zone zone)::date;
  finish_at timestamptz;
  period_start timestamptz;
  remaining interval := make_interval(mins=>minutes);
  available interval;
begin
  if minutes=0 then return start_at; end if;
  for day_number in 0..3700 loop
    if extract(isodow from date_local)::smallint=any(workdays) and not date_local=any(excluded) then
      period_start:=greatest(start_at,(date_local+opening) at time zone zone);
      finish_at:=(date_local+closing) at time zone zone;
      available:=finish_at-period_start;
      if available>interval '0' then
        if remaining<=available then return period_start+remaining; end if;
        remaining:=remaining-available;
      end if;
    end if;
    date_local:=date_local+1;
  end loop;
  raise exception 'Working calendar exhausted' using errcode='22023';
end; $$;

create function app_private.sla_snapshot(case_row app_private.complaints, cycle_start timestamptz, existing_policy uuid default null)
returns void language plpgsql set search_path='' as $$
declare
  policy app_private.sla_policies%rowtype;
  deadline timestamptz;
  minutes integer;
  priority_name text := coalesce(case_row.effective_priority,'normal');
begin
  select p.* into policy from app_private.sla_policies p where p.institution_id=case_row.institution_id
    and (existing_policy is null or p.id=existing_policy) order by p.version desc limit 1;
  if not found then return; end if;
  minutes:=coalesce((policy.category_minutes->(case_row.category_id::text)->>priority_name)::integer,
    (policy.priority_minutes->>priority_name)::integer);
  deadline:=app_private.sla_business_add(cycle_start,minutes,policy.timezone,policy.working_days,policy.opens,policy.closes,policy.holidays);
  update app_private.complaint_deadlines set replaced_at=now() where complaint_id=case_row.id and replaced_at is null;
  insert into app_private.complaint_deadlines(institution_id,complaint_id,policy_id,cycle,priority,started_at,warning_at,due_at,escalation_at)
  values(case_row.institution_id,case_row.id,policy.id,case_row.resolution_cycle,priority_name,cycle_start,
    app_private.sla_business_add(cycle_start,greatest(minutes-policy.warning_minutes,0),policy.timezone,policy.working_days,policy.opens,policy.closes,policy.holidays),
    deadline,app_private.sla_business_add(deadline,policy.escalation_minutes,policy.timezone,policy.working_days,policy.opens,policy.closes,policy.holidays));
end; $$;

create function app_private.notification_allowed(recipient uuid, tenant uuid, case_id uuid, audience text) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=recipient and u.email_confirmed_at is not null
   and (u.banned_until is null or u.banned_until<=now()))
 and (
   (audience='account' and (tenant is null or exists(select 1 from public.institutions where id=tenant and status='active')))
   or exists(
     select 1 from public.institution_memberships m join public.institutions i on i.id=m.institution_id
     join public.membership_roles mr on (mr.institution_id,mr.membership_id)=(m.institution_id,m.id)
     join public.role_permissions rp on rp.role_id=mr.role_id join public.permissions p on p.id=rp.permission_id
     where m.user_id=recipient and m.institution_id=tenant and m.status='active' and i.status='active'
       and (
         (audience='admin' and p.code='complaints.manage')
         or (audience='student' and p.code='complaints.submit' and exists(
           select 1 from app_private.complaint_identities x where x.institution_id=tenant and x.complaint_id=case_id and x.student_membership_id=m.id))
         or (audience='officer' and p.code='complaints.work' and exists(
           select 1 from app_private.complaint_assignments a where a.institution_id=tenant and a.complaint_id=case_id
             and a.officer_membership_id=m.id and a.ended_at is null))
       )
   )
 );
$$;
-- Invitation notices are scoped to the intended verified mailbox and hidden when a pending invite ceases to be usable.
create function app_private.notification_event_allowed(recipient_user uuid, tenant_id uuid, source_event uuid, event_kind text)
returns boolean language sql stable set search_path='' as $$
  select event_kind not in ('staff_invited','student_activation_invited') or exists (
    select 1 from app_private.onboarding_invitations i
    join auth.users u on u.id=recipient_user and lower(u.email)=i.recipient
    where (i.institution_id,i.id)=(tenant_id,source_event) and i.revoked_at is null
      and (i.accepted_by=recipient_user or (i.accepted_at is null and i.expires_at>now()))
  );
$$;

create function app_private.notify_recipient(recipient uuid, tenant uuid, case_id uuid, audience text, source uuid, event_kind text)
returns void language plpgsql set search_path='' as $$
declare notification uuid;
begin
  if not app_private.notification_allowed(recipient,tenant,case_id,audience) then return; end if;
  insert into app_private.notifications(recipient_id,institution_id,complaint_id,scope,event_key,kind)
    values(recipient,tenant,case_id,audience,source,event_kind)
    on conflict(event_key,recipient_id,scope) do nothing returning id into notification;
  if notification is not null and exists(select 1 from app_private.notification_preferences where user_id=recipient and email) then
    insert into app_private.notification_deliveries(notification_id) values(notification);
  end if;
end; $$;
create function app_private.notify_case(tenant uuid, case_id uuid, source uuid, event_kind text, audiences text[], actor uuid default null)
returns void language plpgsql set search_path='' as $$
declare
  target record;
  audience text;
begin
  for target in select distinct m.user_id from public.institution_memberships m
    where m.institution_id=tenant and m.status='active' and m.user_id is distinct from actor
  loop
    foreach audience in array audiences loop
      perform app_private.notify_recipient(target.user_id,tenant,case_id,audience,source,event_kind);
    end loop;
  end loop;
end; $$;

create function app_private.on_complaint_service_event() returns trigger
language plpgsql set search_path='' as $$
declare
  case_row app_private.complaints%rowtype;
  existing app_private.complaint_deadlines%rowtype;
  audiences text[];
begin
  if new.action in ('submit_complaint','confirm_complaint_priority','decide_complaint_reopening') then
    select c.* into strict case_row from app_private.complaints c where c.id=new.complaint_id;
    if new.action='submit_complaint' or new.to_status='reopened' and new.from_status='closed' then
      perform app_private.sla_snapshot(case_row,now());
    elsif new.action='confirm_complaint_priority' then
      select d.* into existing from app_private.complaint_deadlines d where d.complaint_id=new.complaint_id and d.replaced_at is null;
      if found and existing.priority is distinct from case_row.effective_priority then
        perform app_private.sla_snapshot(case_row,existing.started_at,existing.policy_id);
      end if;
    end if;
  end if;
  audiences:=case new.action
    when 'submit_complaint' then array['admin']
    when 'assign_complaint' then array['officer','student']
    when 'confirm_complaint_priority' then array['student','officer']
    when 'add_progress' then array['student']
    when 'submit_resolution' then array['admin','student']
    when 'approve_complaint_closure' then array['student','officer']
    when 'reject_complaint_resolution' then array['officer']
    when 'request_complaint_reopening' then array['admin']
    when 'decide_complaint_reopening' then array['student','officer']
    else array[]::text[] end;
  if cardinality(audiences)>0 then
    perform app_private.notify_case(new.institution_id,new.complaint_id,new.id,new.action,audiences,new.actor_id);
  end if;
  return new;
end; $$;
create trigger complaint_service_event after insert on app_private.complaint_status_events
for each row execute function app_private.on_complaint_service_event();

create function app_private.on_application_notification() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.action in ('approved','rejected','additional_information_requested') then
    perform app_private.notify_recipient(a.applicant_id,a.institution_id,null,'account',new.id,'application_'||new.action)
    from app_private.institution_applications a where a.id=new.application_id;
  end if;
  return new;
end; $$;
create trigger notify_application_review after insert on app_private.application_reviews
for each row execute function app_private.on_application_notification();

create function app_private.on_invitation_notification() returns trigger
language plpgsql set search_path='' as $$
declare role_code text;
begin
  if tg_op='INSERT' then
    select code into role_code from public.roles where id=new.role_id;
    perform app_private.notify_recipient(u.id,new.institution_id,null,'account',new.id,
      case when role_code='student' then 'student_activation_invited' else 'staff_invited' end)
      from auth.users u where lower(u.email)=new.recipient;
  elsif old.accepted_at is null and new.accepted_at is not null then
    -- Distinct event key for activation. The existing invitation remains independently deduplicated.
    perform app_private.notify_recipient(new.accepted_by,new.institution_id,null,'account',gen_random_uuid(),'membership_activated');
  end if;
  return new;
end; $$;
create trigger notify_onboarding_invitation after insert or update of accepted_at on app_private.onboarding_invitations
for each row execute function app_private.on_invitation_notification();

create function app_private.operate_complaint_services(operation text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
  member uuid;
  case_id uuid;
  config app_private.sla_policies%rowtype;
  priority text;
  pair record;
  policy_number integer;
  inbox jsonb;
begin
  if not app_private.verified_session() then raise exception 'Verified session required' using errcode='42501'; end if;
  if jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>30000 then
    raise exception 'Invalid request' using errcode='22023';
  end if;
  if operation='preferences' then
    if jsonb_typeof(data->'inApp')='boolean' and jsonb_typeof(data->'email')='boolean' then
      insert into app_private.notification_preferences(user_id,in_app,email)
        values(actor,(data->>'inApp')::boolean,(data->>'email')::boolean)
        on conflict(user_id) do update set in_app=excluded.in_app,email=excluded.email;
    end if;
    return coalesce((select jsonb_build_object('inApp',in_app,'email',email)
      from app_private.notification_preferences where user_id=actor),'{"inApp":true,"email":false}');
  elsif operation in ('inbox','mark_read') then
    if operation='mark_read' then
      update app_private.notifications n set read_at=coalesce(read_at,now())
      where n.recipient_id=actor and n.id=(data->>'id')::uuid
        and app_private.notification_allowed(actor,n.institution_id,n.complaint_id,n.scope)
        and app_private.notification_event_allowed(actor,n.institution_id,n.event_key,n.kind)
        and (n.scope<>'admin' or auth.jwt()->>'aal'='aal2');
      return jsonb_build_object('updated',found);
    end if;
    -- Backfill active invitations sent before the recipient had a verified account.
    perform app_private.notify_recipient(actor,i.institution_id,null,'account',i.id,
      case when r.code='student' then 'student_activation_invited' else 'staff_invited' end)
    from app_private.onboarding_invitations i join public.roles r on r.id=i.role_id
    join auth.users u on u.id=actor and lower(u.email)=i.recipient
    where i.accepted_at is null and i.revoked_at is null and i.expires_at>now();
    with visible as (
      select n.id,n.kind,n.institution_id,n.complaint_id,n.scope,n.read_at,n.created_at
      from app_private.notifications n where n.recipient_id=actor
        and app_private.notification_allowed(actor,n.institution_id,n.complaint_id,n.scope)
        and app_private.notification_event_allowed(actor,n.institution_id,n.event_key,n.kind)
        and (n.scope<>'admin' or auth.jwt()->>'aal'='aal2')
        and coalesce((select in_app from app_private.notification_preferences where user_id=actor),true)
    )
    select jsonb_build_object('unread',(select count(*) from visible where read_at is null),
      'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc)
        from (select * from visible order by created_at desc limit 100) i),'[]')) into inbox;
    return inbox;
  end if;

  tenant:=(data->>'institutionId')::uuid;
  if not app_private.active_member(tenant) then raise exception 'Workspace unavailable' using errcode='42501'; end if;
  if operation in ('sla_policy','sla_save','escalations') then
    if not app_private.has_permission(tenant,'sla.manage') then raise exception 'SLA administration and MFA required' using errcode='42501'; end if;
    if operation='sla_policy' then
      return (select to_jsonb(p)-'author'-'institution_id' from app_private.sla_policies p where p.institution_id=tenant
        order by version desc limit 1);
    elsif operation='escalations' then
      return coalesce((select jsonb_agg(to_jsonb(e)-'institution_id' order by e.created_at desc)
        from (select * from app_private.sla_escalations where institution_id=tenant order by created_at desc limit 100) e),'[]');
    end if;
    config.timezone:=data->>'timezone';
    if not exists(select 1 from pg_timezone_names where name=config.timezone) then raise exception 'Unknown time zone' using errcode='22023'; end if;
    if jsonb_typeof(data->'workingDays') is distinct from 'array' or jsonb_typeof(data->'holidays') is distinct from 'array'
      or jsonb_typeof(data->'priorityMinutes') is distinct from 'object' or jsonb_typeof(coalesce(data->'categoryMinutes','{}')) is distinct from 'object' then
      raise exception 'Invalid calendar or priorities' using errcode='22023';
    end if;
    config.working_days:=array(select distinct value::smallint from jsonb_array_elements_text(data->'workingDays'));
    config.holidays:=array(select distinct value::date from jsonb_array_elements_text(data->'holidays'));
    config.opens:=(data->>'opens')::time;
    config.closes:=(data->>'closes')::time;
    config.priority_minutes:=data->'priorityMinutes';
    config.category_minutes:=coalesce(data->'categoryMinutes','{}');
    foreach priority in array array['low','normal','high','urgent'] loop
      if coalesce((config.priority_minutes->>priority)::integer,0) not between 1 and 10080 then
        raise exception 'Every priority needs 1–10080 business minutes' using errcode='22023';
      end if;
    end loop;
    for pair in select key,value from jsonb_each(config.category_minutes) loop
      if not exists(select 1 from app_private.complaint_categories c where c.id::text=pair.key and c.institution_id=tenant and c.active)
        or jsonb_typeof(pair.value)<>'object' then raise exception 'Invalid category override' using errcode='22023'; end if;
      foreach priority in array array['low','normal','high','urgent'] loop
        if pair.value ? priority and coalesce((pair.value->>priority)::integer,0) not between 1 and 10080 then
          raise exception 'Invalid category deadline' using errcode='22023';
        end if;
      end loop;
    end loop;
    perform pg_advisory_xact_lock(hashtextextended(tenant::text,319));
    select coalesce(max(version),0)+1 into policy_number from app_private.sla_policies where institution_id=tenant;
    insert into app_private.sla_policies(institution_id,version,timezone,working_days,opens,closes,holidays,
      priority_minutes,category_minutes,warning_minutes,escalation_minutes,recommendation,author)
      values(tenant,policy_number,config.timezone,config.working_days,config.opens,config.closes,config.holidays,
        config.priority_minutes,config.category_minutes,(data->>'warningMinutes')::integer,(data->>'escalationMinutes')::integer,
        data->>'recommendation',actor);
    return jsonb_build_object('version',policy_number);
  end if;
  case_id:=(data->>'complaintId')::uuid;
  select m.id into member from public.institution_memberships m where m.institution_id=tenant and m.user_id=actor;
  if not exists(select 1 from app_private.complaints c where c.institution_id=tenant and c.id=case_id)
    or not app_private.complaint_visible(tenant,case_id,member,
      app_private.has_permission(tenant,'complaints.manage'),app_private.has_permission(tenant,'complaints.submit'),
      app_private.has_permission(tenant,'complaints.work')) then raise exception 'Complaint unavailable' using errcode='42501'; end if;
  if operation='case_services' then
    return jsonb_build_object('uploadsEnabled',false,
      'attachments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'type',mime_type,'bytes',bytes))
        from app_private.complaint_attachments a where a.institution_id=tenant and a.complaint_id=case_id and a.state='clean'),'[]'),
      'sla',(select jsonb_build_object('version',p.version,'dueAt',d.due_at,'remainingSeconds',greatest(0,extract(epoch from d.due_at-now())),
        'escalated',exists(select 1 from app_private.sla_escalations where deadline_id=d.id and kind='escalated'))
        from app_private.complaint_deadlines d join app_private.sla_policies p on p.id=d.policy_id
        where d.institution_id=tenant and d.complaint_id=case_id and d.replaced_at is null));
  end if;
  -- No object key, upload ticket or signed download is issued by this local-only milestone.
  raise exception 'Attachment storage unavailable until scanner and Storage verification' using errcode='PT503';
end; $$;

create function app_private.process_complaint_services() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  due record;
  event_id uuid;
  count_events integer:=0;
begin
  for due in select d.id,d.institution_id,d.complaint_id,t.kind,p.recommendation
    from app_private.complaint_deadlines d join app_private.complaints c on (c.institution_id,c.id)=(d.institution_id,d.complaint_id)
    join public.institutions i on i.id=d.institution_id join app_private.sla_policies p on p.id=d.policy_id
    cross join lateral (values ('warning',d.warning_at),('overdue',d.due_at),('escalated',d.escalation_at)) t(kind,threshold)
    where d.replaced_at is null and c.status<>'closed' and i.status='active' and t.threshold<=now()
      and not exists(select 1 from app_private.sla_escalations e where e.deadline_id=d.id and e.kind=t.kind)
    order by t.threshold,d.id,t.kind limit 100 for update of c skip locked
  loop
    -- The candidate query can predate acquisition of the complaint lock.
    -- Read current state again before emitting anything for a superseded deadline.
    if not exists (
      select 1 from app_private.complaint_deadlines d
      join app_private.complaints c on (c.institution_id,c.id)=(d.institution_id,d.complaint_id)
      join public.institutions i on i.id=d.institution_id
      where d.id=due.id and d.replaced_at is null and c.status<>'closed' and i.status='active'
    ) then continue; end if;
    insert into app_private.sla_escalations(institution_id,complaint_id,deadline_id,kind,recommendation)
      values(due.institution_id,due.complaint_id,due.id,due.kind,case when due.kind='escalated' then due.recommendation end)
      on conflict(deadline_id,kind) do nothing returning id into event_id;
    if event_id is not null then
      perform app_private.notify_case(due.institution_id,due.complaint_id,event_id,'sla_'||due.kind,array['admin','officer']);
      count_events:=count_events+1;
    end if;
  end loop;
  -- Only empty reservations can be removed without an object-store reconciliation worker.
  delete from app_private.complaint_attachments where state='reserved' and expires_at<=now();
  update app_private.complaint_attachments set state='pending_delete' where state in ('quarantined','rejected','clean') and retain_until<=now();
  return jsonb_build_object('eventsCreated',count_events);
end; $$;

create function app_private.notification_delivery(lease uuid, outcome text default null, notification uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  job record;
begin
  if lease is null then raise exception 'Lease required' using errcode='22023'; end if;
  if outcome is not null then
    if outcome not in ('sent','failed') then raise exception 'Invalid delivery outcome' using errcode='22023'; end if;
    update app_private.notification_deliveries d set
      state=case when outcome='sent' then 'sent' when attempts>=8 then 'failed' else 'queued' end,
      sent_at=case when outcome='sent' then now() else null end,
      next_attempt_at=now()+make_interval(secs=>least(3600,30*power(2,attempts-1))::integer),
      last_error=case when outcome='failed' then 'transport_error' else null end,
      lease_id=null,leased_until=null
      where d.notification_id=notification and d.lease_id=lease and d.state='queued' and d.leased_until>now();
    return jsonb_build_object('acknowledged',found);
  end if;
  update app_private.notification_deliveries set state='failed',last_error='lease_expired',lease_id=null,leased_until=null
    where state='queued' and attempts>=8 and leased_until<=now();
  select n.id,n.kind,n.event_key,u.email,n.recipient_id,n.institution_id,n.complaint_id,n.scope,
    coalesce(pref.email,false) as email_enabled
    into job from app_private.notification_deliveries d join app_private.notifications n on n.id=d.notification_id
    join auth.users u on u.id=n.recipient_id left join app_private.notification_preferences pref on pref.user_id=n.recipient_id
    where d.state='queued' and d.attempts<8 and d.next_attempt_at<=now() and (d.leased_until is null or d.leased_until<=now())
    order by d.next_attempt_at,n.id limit 1 for update of d skip locked;
  if not found then return null; end if;
  if not job.email_enabled or not app_private.notification_allowed(job.recipient_id,job.institution_id,job.complaint_id,job.scope)
    or not app_private.notification_event_allowed(job.recipient_id,job.institution_id,job.event_key,job.kind) then
    update app_private.notification_deliveries set state='cancelled',lease_id=null,leased_until=null where notification_id=job.id;
    return '{"cancelled":true}'::jsonb;
  end if;
  update app_private.notification_deliveries set attempts=attempts+1,lease_id=lease,leased_until=now()+interval '3 minutes'
    where notification_id=job.id;
  return jsonb_build_object('id',job.id,'recipient',job.email);
end; $$;

create function public.complaint_services(operation text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.operate_complaint_services(operation,data);
end;
create function public.process_complaint_services() returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.process_complaint_services();
end;
create function public.complaint_notification_delivery(lease uuid,outcome text default null,notification uuid default null) returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.notification_delivery(lease,outcome,notification);
end;

do $$
declare relation text;
begin
  foreach relation in array array['complaint_attachments','sla_policies','complaint_deadlines','sla_escalations',
    'notification_preferences','notifications','notification_deliveries']
  loop
    execute format('alter table app_private.%I enable row level security',relation);
    execute format('revoke all on app_private.%I from public, anon, authenticated, service_role',relation);
  end loop;
end; $$;

revoke all on function app_private.sla_business_add(timestamptz,integer,text,smallint[],time,time,date[]),
  app_private.sla_snapshot(app_private.complaints,timestamptz,uuid),
  app_private.notification_allowed(uuid,uuid,uuid,text),app_private.notification_event_allowed(uuid,uuid,uuid,text),
  app_private.notify_recipient(uuid,uuid,uuid,text,uuid,text),
  app_private.notify_case(uuid,uuid,uuid,text,text[],uuid),app_private.on_complaint_service_event(),
  app_private.on_application_notification(),app_private.on_invitation_notification(),app_private.operate_complaint_services(text,jsonb),
  app_private.process_complaint_services(),app_private.notification_delivery(uuid,text,uuid),
  public.complaint_services(text,jsonb),public.process_complaint_services(),public.complaint_notification_delivery(uuid,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.complaint_services(text,jsonb),app_private.operate_complaint_services(text,jsonb) to authenticated;
grant execute on function public.process_complaint_services(),app_private.process_complaint_services(),
  public.complaint_notification_delivery(uuid,text,uuid),app_private.notification_delivery(uuid,text,uuid) to service_role;
