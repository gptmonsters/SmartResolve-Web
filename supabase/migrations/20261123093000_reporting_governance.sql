alter table public.institution_settings
  add column branding_color text not null default '#087C58' check (branding_color ~ '^#[0-9A-Fa-f]{6}$'),
  add column contact_email text check (length(contact_email)<=254),
  add column priority_labels jsonb not null default '{"low":"Low","normal":"Normal","high":"High","urgent":"Urgent"}';

create table app_private.management_audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id),
  actor uuid not null references auth.users(id),
  action text not null,
  subject uuid,
  created_at timestamptz not null default now()
);
create index management_audit_scope on app_private.management_audit(institution_id,created_at desc,id);
create trigger management_audit_immutable before update or delete on app_private.management_audit
  for each row execute function app_private.complaint_history_immutable();
create trigger institution_status_immutable before update or delete on public.institution_status_events
  for each row execute function app_private.complaint_history_immutable();

create table app_private.retention_holds (
  institution_id uuid not null,
  complaint_id uuid not null,
  active boolean not null,
  reason text not null check(length(btrim(reason)) between 1 and 1000),
  updated_at timestamptz not null default now(),
  primary key(institution_id,complaint_id),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id)
);
create table app_private.report_usage (
  actor uuid not null references auth.users(id),
  minute timestamptz not null,
  requests integer not null,
  primary key(actor,minute)
);
create index reporting_cohort on app_private.complaints(institution_id,created_at) where not confidential;
create index reporting_feedback on app_private.complaint_feedback(institution_id,complaint_id,created_at);
create index reporting_resolution on app_private.complaint_resolutions(institution_id,complaint_id,cycle);

alter table app_private.management_audit enable row level security;
alter table app_private.retention_holds enable row level security;
alter table app_private.report_usage enable row level security;
revoke all on app_private.management_audit,app_private.retention_holds,app_private.report_usage
  from public,anon,authenticated,service_role;

create function app_private.management_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare tenant uuid;
declare subject_id uuid;
begin
  if auth.uid() is null then return null; end if;
  if tg_op='DELETE' then
    tenant:=old.institution_id;
    subject_id:=old.id;
  else
    tenant:=new.institution_id;
    subject_id:=new.id;
  end if;
  insert into app_private.management_audit(institution_id,actor,action,subject)
    values(tenant,auth.uid(),tg_table_name||'.'||lower(tg_op),subject_id);
  return null;
end; $$;
create trigger settings_audit after update on public.institution_settings for each row execute function app_private.management_event();
create trigger units_audit after insert or update on public.organization_units for each row execute function app_private.management_event();
create trigger categories_audit after insert or update on app_private.complaint_categories for each row execute function app_private.management_event();
create trigger roles_audit after insert or delete on public.membership_roles for each row execute function app_private.management_event();
create trigger sla_policy_audit after insert on app_private.sla_policies for each row execute function app_private.management_event();

create function app_private.report_csv_cell(value text) returns text
language sql immutable set search_path='' as $$
  select '"'||replace(case when value ~ '^[[:space:][:cntrl:]]*[=+@-]' or value ~ '^[[:cntrl:]]'
    then ''''||value else value end,'"','""')||'"';
$$;

-- Build a bounded single-page PDF from fixed ASCII labels and numeric metrics.
create function app_private.report_pdf(metrics jsonb) returns text
language plpgsql immutable set search_path='' as $$
declare
  document text:='%PDF-1.4'||chr(10);
  content text:='BT /F1 16 Tf 48 780 Td (SmartResolve complaint report) Tj /F1 11 Tf';
  offsets integer[]:=array[]::integer[];
  object_body text;
  item record;
  object_offset integer;
  position_of_xref integer;
begin
  for item in select key,value from jsonb_each_text(metrics) order by key loop
    if item.key ~ '^[a-z_]+$' and item.value ~ '^[0-9.]+$' then
      content:=content||' 0 -23 Td ('||replace(item.key,'_',' ')||': '||item.value||') Tj';
    end if;
  end loop;
  content:=content||' ET'||chr(10);
  for n in 1..5 loop
    offsets:=array_append(offsets,octet_length(document));
    object_body:=case n when 1 then '<< /Type /Catalog /Pages 2 0 R >>'
      when 2 then '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'
      when 3 then '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'
      when 4 then '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
      else '<< /Length '||octet_length(content)||' >>'||chr(10)||'stream'||chr(10)||content||'endstream' end;
    document:=document||n||' 0 obj'||chr(10)||object_body||chr(10)||'endobj'||chr(10);
  end loop;
  position_of_xref:=octet_length(document);
  document:=document||'xref'||chr(10)||'0 6'||chr(10)||'0000000000 65535 f '||chr(10);
  foreach object_offset in array offsets loop
    document:=document||lpad(object_offset::text,10,'0')||' 00000 n '||chr(10);
  end loop;
  return document||'trailer << /Size 6 /Root 1 0 R >>'||chr(10)||'startxref'||chr(10)||position_of_xref||chr(10)||'%%EOF'||chr(10);
end; $$;

create function app_private.institution_report(tenant uuid, filters jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare
  zone text;
  start_date date;
  end_date date;
  from_ts timestamptz;
  to_ts timestamptz;
  grouping text:=coalesce(filters->>'period','month');
  category uuid:=nullif(filters->>'categoryId','')::uuid;
  unit uuid:=nullif(filters->>'unitId','')::uuid;
  officer uuid:=nullif(filters->>'officerId','')::uuid;
  status_filter text:=nullif(filters->>'status','');
  priority_filter text:=nullif(filters->>'priority','');
  sla_filter text:=nullif(filters->>'sla','');
  result jsonb;
begin
  select s.timezone into zone from public.institution_settings s where s.institution_id=tenant;
  zone:=coalesce(zone,'UTC');
  start_date:=coalesce((filters->>'from')::date,date_trunc('year',now() at time zone zone)::date);
  end_date:=coalesce((filters->>'to')::date,(now() at time zone zone)::date+1);
  if not isfinite(start_date) or not isfinite(end_date) or end_date-start_date not between 1 and 366 or grouping not in ('month','quarter','year')
    or (status_filter is not null and status_filter not in ('submitted','under_review','assigned','in_progress','resolution_submitted','closed','reopened'))
    or (priority_filter is not null and priority_filter not in ('low','normal','high','urgent','unconfirmed'))
    or (sla_filter is not null and sla_filter not in ('met','missed','overdue','on_track','unconfigured')) then
    raise exception 'Invalid report filters; use a date range of at most 366 days' using errcode='22023';
  end if;
  from_ts:=start_date::timestamp at time zone zone;
  to_ts:=end_date::timestamp at time zone zone;
  with cohort as materialized (
    select c.id,c.status,c.category_id,c.organization_unit_id,c.created_at,c.closed_at,c.resolution_cycle,
      coalesce(c.effective_priority,'unconfirmed') as priority,a.officer_membership_id,d.started_at,d.due_at,
      case when d.id is null then 'unconfigured' when c.status='closed' then
        case when c.closed_at<=d.due_at then 'met' else 'missed' end
        when d.due_at<now() then 'overdue' else 'on_track' end as sla
    from app_private.complaints c
    left join app_private.complaint_assignments a on (a.institution_id,a.complaint_id)=(tenant,c.id) and a.ended_at is null
    left join app_private.complaint_deadlines d on (d.institution_id,d.complaint_id)=(tenant,c.id) and d.replaced_at is null
    where c.institution_id=tenant and not c.confidential and c.created_at>=from_ts and c.created_at<to_ts
      and (category is null or c.category_id=category) and (unit is null or c.organization_unit_id=unit)
      and (officer is null or a.officer_membership_id=officer) and (status_filter is null or c.status=status_filter)
      and (priority_filter is null or coalesce(c.effective_priority,'unconfirmed')=priority_filter)
    order by c.created_at,c.id limit 20001
  ), filtered as materialized (
    select * from cohort c where sla_filter is null or c.sla=sla_filter
  ), groups as (
    select g.kind,g.label,count(*) as total
    from filtered c
    join app_private.complaint_categories cat on (cat.institution_id,cat.id)=(tenant,c.category_id)
    join public.organization_units u on (u.institution_id,u.id)=(tenant,c.organization_unit_id)
    cross join lateral (values ('Category',cat.name),('Department',u.name),('Priority',c.priority),
      ('Period',to_char(date_trunc(grouping,c.created_at at time zone zone),'YYYY-MM-DD'))) g(kind,label)
    group by g.kind,g.label having count(*)>=5 order by g.kind,g.label limit 200
  ), satisfaction as (
    select to_char(date_trunc(grouping,f.created_at at time zone zone),'YYYY-MM-DD') as period,
      round(avg(f.rating),2) as rating,count(*) as responses
    from app_private.complaint_feedback f join filtered c on c.id=f.complaint_id
    where f.institution_id=tenant and f.created_at>=from_ts and f.created_at<to_ts
    group by 1 having count(*)>=5 order by 1
  ), accepted_officer as (
    select r.submitted_by,count(*) as completed
    from app_private.complaint_resolutions r join filtered c on c.id=r.complaint_id
    where r.institution_id=tenant and r.status='accepted' group by r.submitted_by
  ), workloads as (
    select a.officer_membership_id as officer_id, coalesce(p.display_name,'Officer') as officer_name,
      count(distinct a.complaint_id) as assigned,
      coalesce(max(res.completed),0) as accepted_resolutions,
      count(*) filter(where a.ended_at is null and c.status<>'closed') as active,
      count(*) filter(where a.ended_at is not null) as ended_assignments,
      count(*) filter(where a.ended_at is null and c.status='resolution_submitted') as pending_reviews,
      count(*) filter(where c.status='closed' and a.ended_at is null) as closed,
      round(avg(extract(epoch from (c.closed_at-a.assigned_at))/3600)
        filter(where c.status='closed' and a.ended_at is null),2) as average_handling_hours,
      round(100.0*count(*) filter(where a.ended_at is null and c.sla='met')/
        nullif(count(*) filter(where a.ended_at is null and c.sla in ('met','missed')),0),2) as sla_percent
    from filtered c join app_private.complaint_assignments a on (a.institution_id,a.complaint_id)=(tenant,c.id)
    join public.institution_memberships m on (m.institution_id,m.id)=(tenant,a.officer_membership_id)
    left join public.profiles p on p.user_id=m.user_id
    left join accepted_officer res on res.submitted_by=m.user_id
    group by a.officer_membership_id,p.display_name having count(distinct a.complaint_id)>=5
    order by assigned desc,a.officer_membership_id limit 100
  )
  select jsonb_build_object('timezone',zone,'from',start_date,'toExclusive',end_date,
    'truncated',(select count(*)>20000 from cohort),
    'groups',coalesce((select jsonb_agg(to_jsonb(g)) from groups g),'[]'),
    'satisfaction',coalesce((select jsonb_agg(to_jsonb(s)) from satisfaction s),'[]'),
    'officers',coalesce((select jsonb_agg(to_jsonb(w)) from workloads w),'[]'),
    'reassignments',coalesce((select jsonb_agg(to_jsonb(h)) from (
      select w.officer_name,a.assigned_at,a.ended_at
      from app_private.complaint_assignments a join filtered c on c.id=a.complaint_id
      join workloads w on w.officer_id=a.officer_membership_id
      where a.institution_id=tenant and a.ended_at is not null
      order by a.ended_at desc,a.id limit 50
    ) h),'[]'),
    'metrics',(select jsonb_build_object('total',count(*),'new',count(*) filter(where c.status='submitted'),
      'open',count(*) filter(where c.status<>'closed'),'in_progress',count(*) filter(where c.status='in_progress'),
      'resolution_submitted',count(*) filter(where c.status='resolution_submitted'),'closed',count(*) filter(where c.status='closed'),
      'reopened',count(*) filter(where c.resolution_cycle>1),'overdue',count(*) filter(where c.sla='overdue'),
      'average_resolution_hours',round(avg(extract(epoch from (c.closed_at-coalesce(
        c.started_at,case when c.resolution_cycle=1 then c.created_at else (
          select e.created_at from app_private.complaint_status_events e
          where (e.institution_id,e.complaint_id)=(tenant,c.id)
            and e.action='decide_complaint_reopening' and e.from_status='closed' and e.to_status='reopened'
            and e.resolution_cycle=c.resolution_cycle-1
          order by e.created_at desc,e.id limit 1
        ) end)))/3600) filter(where c.status='closed'),2),
      'sla_compliance_percent',round(100.0*count(*) filter(where c.sla='met')/
        nullif(count(*) filter(where c.sla in ('met','missed')),0),2)) from filtered c))
  into result;
  if (result->>'truncated')::boolean then raise exception 'Report exceeds 20000 complaints; narrow the date range' using errcode='22023'; end if;
  return result-'truncated';
end; $$;

create function app_private.validate_reporting_timezone() returns trigger
language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from pg_timezone_names z where z.name=new.timezone) then
    raise exception 'Unknown time zone' using errcode='22023';
  end if;
  return new;
end; $$;
create trigger validate_reporting_timezone before insert or update of timezone on public.institution_settings
  for each row execute function app_private.validate_reporting_timezone();

create function app_private.institution_management(operation text, data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  tenant uuid:=(data->>'institutionId')::uuid;
  item uuid;
  result jsonb;
  stamp timestamptz:=date_trunc('minute',now());
  attempts integer;
  format text;
  h_reason text;
  facility_name text;
  labels jsonb;
  level text;
begin
  if auth.jwt()->>'aal' is distinct from 'aal2' or not app_private.has_permission(tenant,'settings.manage') then
    raise exception 'Institution administration with MFA required' using errcode='42501';
  end if;
  if jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>20000 then
    raise exception 'Invalid management request' using errcode='22023';
  end if;
  if operation in ('analytics','export') then
    delete from app_private.report_usage r where r.actor=auth.uid() and r.minute<stamp;
    insert into app_private.report_usage(actor,minute,requests) values(auth.uid(),stamp,1)
      on conflict(actor,minute) do update set requests=app_private.report_usage.requests+1
      returning requests into attempts;
    if attempts>12 then raise exception 'Report rate limit exceeded' using errcode='PT429'; end if;
    result:=app_private.institution_report(tenant,coalesce(data->'filters','{}'));
    insert into app_private.management_audit(institution_id,actor,action)
      values(tenant,auth.uid(),case operation when 'analytics' then 'report.generate' else 'report.export' end);
    if operation='analytics' then return result; end if;
    format:=data->>'format';
    if format='pdf' then return jsonb_build_object('content',app_private.report_pdf(result->'metrics')); end if;
    if format='csv' then
      return jsonb_build_object('content','section,label,value'||chr(13)||chr(10)||coalesce((
        select string_agg(app_private.report_csv_cell(section)||','||app_private.report_csv_cell(label)||','||
          app_private.report_csv_cell(value),chr(13)||chr(10) order by section,label)
        from (
          select 'Metric' as section,e.key as label,coalesce(e.value,'') as value from jsonb_each_text(result->'metrics') e
          union all select g->>'kind',g->>'label',g->>'total' from jsonb_array_elements(result->'groups') g
          union all select 'Satisfaction',g->>'period',g->>'rating' from jsonb_array_elements(result->'satisfaction') g
          union all select 'Officer: '||(o->>'officer_name'),m.key,coalesce(m.value,'')
            from jsonb_array_elements(result->'officers') o cross join lateral jsonb_each_text(o-'officer_id'-'officer_name') m
        ) lines),''));
    end if;
    raise exception 'Unknown export format' using errcode='22023';
  elsif operation='options' then
    return jsonb_build_object(
      'name',(select i.name from public.institutions i where i.id=tenant),
      'settings',(select to_jsonb(s)-'id'-'institution_id' from public.institution_settings s where s.institution_id=tenant),
      'categories',coalesce((select jsonb_agg(to_jsonb(c)-'institution_id' order by c.name) from
        (select id,name,active,institution_id from app_private.complaint_categories where institution_id=tenant order by name,id limit 250) c),'[]'),
      'units',coalesce((select jsonb_agg(to_jsonb(u) order by u.name) from
        (select id,name,active,unit_type from public.organization_units where institution_id=tenant order by name,id limit 250) u),'[]'),
      'officers',coalesce((select jsonb_agg(to_jsonb(o) order by o.name) from
        (select m.id,coalesce(p.display_name,'Officer') as name from public.institution_memberships m
         left join public.profiles p on p.user_id=m.user_id
         where m.institution_id=tenant and m.status='active' and exists(
           select 1 from public.membership_roles mr join public.roles r on r.id=mr.role_id
           where (mr.institution_id,mr.membership_id)=(tenant,m.id) and r.code='officer')
         order by 2,m.id limit 250) o),'[]'));
  elsif operation='save_settings' then
    facility_name:=btrim(data->>'name');
    labels:=data->'priorities';
    if facility_name is null or length(facility_name) not between 1 and 200
      or jsonb_typeof(labels) is distinct from 'object'
      or labels-array['low','normal','high','urgent'] <> '{}'::jsonb
      or (nullif(data->>'contact','') is not null and (data->>'contact') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
      raise exception 'Invalid institution settings' using errcode='22023';
    end if;
    foreach level in array array['low','normal','high','urgent'] loop
      if jsonb_typeof(labels->level) is distinct from 'string' or length(btrim(labels->>level)) not between 1 and 40 then
        raise exception 'Priority labels must contain 1 to 40 characters' using errcode='22023';
      end if;
    end loop;
    update public.institutions i set name=facility_name where i.id=tenant;
    insert into public.institution_settings(institution_id,timezone,retention_days,reopening_window_days,branding_color,contact_email,priority_labels)
      values(tenant,data->>'timezone',(data->>'retentionDays')::integer,(data->>'reopeningDays')::integer,
        data->>'color',nullif(data->>'contact',''),labels)
      on conflict(institution_id) do update set timezone=excluded.timezone,retention_days=excluded.retention_days,
        reopening_window_days=excluded.reopening_window_days,branding_color=excluded.branding_color,
        contact_email=excluded.contact_email,priority_labels=excluded.priority_labels;
    insert into app_private.management_audit(institution_id,actor,action) values(tenant,auth.uid(),'institution.settings_saved');
  elsif operation='save_category' then
    item:=nullif(data->>'id','')::uuid;
    if item is null then
      insert into app_private.complaint_categories(institution_id,name,active) values(tenant,btrim(data->>'name'),(data->>'active')::boolean);
    else
      update app_private.complaint_categories set name=btrim(data->>'name'),active=(data->>'active')::boolean
        where (institution_id,id)=(tenant,item);
      if not found then raise exception 'Category unavailable' using errcode='22023'; end if;
    end if;
  elsif operation='save_unit' then
    if not app_private.has_permission(tenant,'units.manage') then raise exception 'Unit management required' using errcode='42501'; end if;
    item:=nullif(data->>'id','')::uuid;
    if item is null then
      insert into public.organization_units(institution_id,name,unit_type,parent_id,active)
        values(tenant,btrim(data->>'name'),btrim(data->>'unitType'),nullif(data->>'parentId','')::uuid,(data->>'active')::boolean);
    else
      update public.organization_units set name=btrim(data->>'name'),unit_type=btrim(data->>'unitType'),active=(data->>'active')::boolean
        where (institution_id,id)=(tenant,item);
      if not found then raise exception 'Unit unavailable' using errcode='22023'; end if;
    end if;
  elsif operation='legal_hold' then
    item:=(data->>'id')::uuid;
    h_reason:=btrim(data->>'reason');
    if not exists(select 1 from app_private.complaints c where (c.institution_id,c.id)=(tenant,item)) then
      raise exception 'Complaint unavailable' using errcode='22023';
    end if;
    insert into app_private.retention_holds(institution_id,complaint_id,reason,active)
      values(tenant,item,h_reason,(data->>'active')::boolean)
      on conflict(institution_id,complaint_id) do update set reason=excluded.reason,active=excluded.active,updated_at=now();
    insert into app_private.management_audit(institution_id,actor,subject,action)
      values(tenant,auth.uid(),item,case when (data->>'active')::boolean then 'retention.hold' else 'retention.release' end);
  elsif operation='retention' then
    return coalesce((select jsonb_agg(to_jsonb(c)) from (
      select c.id,c.tracking_reference,c.closed_at,
        c.closed_at+make_interval(days=>coalesce(s.retention_days,365)) as eligible_at,
        coalesce(h.active,false) as held,
        c.closed_at+make_interval(days=>coalesce(s.retention_days,365))<=now() and not coalesce(h.active,false) as eligible
      from app_private.complaints c left join public.institution_settings s on s.institution_id=c.institution_id
      left join app_private.retention_holds h on (h.institution_id,h.complaint_id)=(c.institution_id,c.id)
      where c.institution_id=tenant and (c.status='closed' or h.active)
      order by c.closed_at nulls first,c.id
      limit 50 offset least(5000,greatest(0,coalesce((data->>'offset')::integer,0)))
    ) c),'[]');
  elsif operation='audit' then
    return coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (
      select * from (
        (select created_at,action from app_private.management_audit where institution_id=tenant order by created_at desc,id limit 5050)
        union all (select created_at,action from app_private.onboarding_audit where institution_id=tenant order by created_at desc,id limit 5050)
        union all (select created_at,action from app_private.complaint_status_events where institution_id=tenant order by created_at desc,id limit 5050)
        union all (select created_at,'institution.'||status from public.institution_status_events where institution_id=tenant order by created_at desc,id limit 5050)
        union all (select created_at,'sla.'||kind from app_private.sla_escalations where institution_id=tenant order by created_at desc,id limit 5050)
      ) events order by created_at desc,action
      limit 50 offset least(5000,greatest(0,coalesce((data->>'offset')::integer,0)))
    ) a),'[]');
  else
    raise exception 'Unknown institution operation' using errcode='22023';
  end if;
  return '{"saved":true}'::jsonb;
end; $$;

create table app_private.worker_health (
  worker text primary key check(worker='complaint_services'),
  last_run_at timestamptz not null,
  last_success_at timestamptz,
  consecutive_failures integer not null check(consecutive_failures>=0)
);
alter table app_private.worker_health enable row level security;
revoke all on app_private.worker_health from public,anon,authenticated,service_role;

create function app_private.record_complaint_worker_run(succeeded boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  insert into app_private.worker_health(worker,last_run_at,last_success_at,consecutive_failures)
    values('complaint_services',clock_timestamp(),case when succeeded then clock_timestamp() end,case when succeeded then 0 else 1 end)
  on conflict(worker) do update set last_run_at=excluded.last_run_at,
    last_success_at=coalesce(excluded.last_success_at,app_private.worker_health.last_success_at),
    consecutive_failures=case when succeeded then 0 else app_private.worker_health.consecutive_failures+1 end;
end; $$;
create function public.record_complaint_worker_run(succeeded boolean) returns void
language sql security invoker set search_path='' begin atomic
  select app_private.record_complaint_worker_run(succeeded);
end;
revoke all on function app_private.record_complaint_worker_run(boolean),public.record_complaint_worker_run(boolean)
  from public,anon,authenticated,service_role;
grant execute on function app_private.record_complaint_worker_run(boolean),public.record_complaint_worker_run(boolean) to service_role;

create table app_private.platform_grant_history (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references auth.users(id),
  target_id uuid not null references auth.users(id),
  action text not null check(action in ('grant','revoke')),
  reason text not null check(length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table app_private.platform_grant_history enable row level security;
revoke all on app_private.platform_grant_history from public,anon,authenticated,service_role;
create trigger platform_grant_history_immutable before update or delete on app_private.platform_grant_history
  for each row execute function app_private.complaint_history_immutable();

create function app_private.platform_governance(operation text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  tenant uuid;
  activity bigint;
  event_id uuid;
  page_offset integer;
begin
  if not app_private.is_platform_admin() then
    raise exception 'Platform administrator with MFA required' using errcode='42501';
  end if;
  if jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>20000 then
    raise exception 'Invalid governance request' using errcode='22023';
  end if;
  tenant:=(data->>'institutionId')::uuid;
  page_offset:=least(5000,greatest(0,coalesce((data->>'offset')::integer,0)));
  if operation='overview' then
    select count(*) into activity from app_private.complaints where created_at>=now()-interval '30 days';
    return jsonb_build_object(
      'institutions',(select jsonb_build_object('total',count(*),'active',count(*) filter(where status='active'),
         'suspended',count(*) filter(where status='suspended')) from public.institutions),
      'applications',(select jsonb_build_object('pending',count(*) filter(where status not in ('approved','rejected')),
         'approved',count(*) filter(where status='approved'),'rejected',count(*) filter(where status='rejected'),
         'last30Days',count(*) filter(where created_at>=now()-interval '30 days')) from app_private.institution_applications),
      'operations',jsonb_build_object('database','responding','complaintsLast30Days',case when activity>=5 then activity end,
         'failedDeliveries',(select count(*) from app_private.notification_deliveries where state='failed'),
         'expiredDeliveryLeases',(select count(*) from app_private.notification_deliveries where state='queued' and leased_until<=now()),
         'queuedDeliveries',(select count(*) from app_private.notification_deliveries where state='queued'),
         'workerLastRun',(select last_run_at from app_private.worker_health where worker='complaint_services'),
         'workerLastSuccess',(select last_success_at from app_private.worker_health where worker='complaint_services'),
         'workerConsecutiveFailures',(select consecutive_failures from app_private.worker_health where worker='complaint_services')));
  elsif operation='institutions' then
    return coalesce((select jsonb_agg(to_jsonb(i)) from (
      select id,name,code,status from public.institutions order by name,id limit 50 offset page_offset
    ) i),'[]');
  elsif operation='institution' and exists(select 1 from public.institutions i where i.id=tenant) then
    select count(*) into activity from app_private.complaints c where c.institution_id=tenant and c.created_at>=now()-interval '30 days';
    return jsonb_build_object('complaintsLast30Days',case when activity>=5 then activity end,
      'verification',coalesce((select jsonb_agg(to_jsonb(r)) from (
        select r.created_at,r.action from app_private.application_reviews r
        join app_private.institution_applications a on a.id=r.application_id where a.institution_id=tenant
        order by r.created_at desc,r.id limit 50
      ) r),'[]'),
      'governance',coalesce((select jsonb_agg(to_jsonb(e)) from (
        select e.status,e.previous_status,e.reason,e.created_at from public.institution_status_events e
        where e.institution_id=tenant order by e.created_at desc,e.id limit 50
      ) e),'[]'),
      'security',coalesce((select jsonb_agg(to_jsonb(e)) from (
        select e.created_at,e.action from app_private.management_audit e where e.institution_id=tenant
          and e.action in ('membership_roles.insert','membership_roles.delete','report.export','retention.hold','retention.release')
        union all select e.created_at,'identity.access' from app_private.complaint_status_events e
          where e.institution_id=tenant and e.action='reveal_confidential_identity'
        order by created_at desc limit 50
      ) e),'[]'));
  elsif operation='set_status' then
    event_id:=app_private.set_institution_status(tenant,data->>'status',data->>'reason');
    return jsonb_build_object('id',event_id);
  elsif operation='audit' then
    return coalesce((select jsonb_agg(to_jsonb(a)) from (
      select * from (
        (select created_at,'institution.'||status as action,institution_id from public.institution_status_events order by created_at desc,id limit 5050)
        union all (select created_at,'application.'||action,null::uuid from app_private.application_reviews order by created_at desc,id limit 5050)
        union all (select created_at,'platform_grant.'||action,null::uuid from app_private.platform_grant_history order by created_at desc,id limit 5050)
      ) combined order by created_at desc,action,institution_id nulls last limit 50 offset page_offset
    ) a),'[]');
  else
    raise exception 'Governance operation unavailable' using errcode='22023';
  end if;
end; $$;

create function public.institution_management(operation text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.institution_management(operation,data);
end;
create function public.platform_governance(operation text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.platform_governance(operation,data);
end;
revoke all on function app_private.management_event(),app_private.validate_reporting_timezone(),app_private.report_csv_cell(text),
  app_private.report_pdf(jsonb),app_private.institution_report(uuid,jsonb),app_private.institution_management(text,jsonb),
  app_private.platform_governance(text,jsonb),public.institution_management(text,jsonb),public.platform_governance(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function app_private.institution_management(text,jsonb),app_private.platform_governance(text,jsonb),
  public.institution_management(text,jsonb),public.platform_governance(text,jsonb) to authenticated;

-- The approved private provisioning boundary remains a database-operator operation.
create function app_private.manage_platform_grant(operator_user uuid,target_user uuid,grant_action text,change_reason text)
returns void language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(410761,72);
  if not exists(select 1 from app_private.platform_admins a where a.user_id=operator_user and a.revoked_at is null) then
    raise exception 'An active platform administrator must authorize the operator request' using errcode='42501';
  end if;
  if change_reason is null or length(btrim(change_reason)) not between 1 and 1000 then
    raise exception 'A reason is required' using errcode='22023';
  end if;
  if grant_action='grant' then
    if not exists(select 1 from auth.users u where u.id=target_user and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())) then
      raise exception 'A verified account is required' using errcode='22023';
    end if;
    insert into app_private.platform_admins(user_id,granted_by) values(target_user,operator_user)
      on conflict(user_id) do update set granted_by=excluded.granted_by,granted_at=now(),revoked_at=null
      where app_private.platform_admins.revoked_at is not null;
  elsif grant_action='revoke' then
    if not exists(select 1 from app_private.platform_admins a join auth.users u on u.id=a.user_id
      where a.revoked_at is null and a.user_id<>target_user and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until<=now())
        and exists(select 1 from auth.mfa_factors m where m.user_id=a.user_id and m.status='verified')) then
      raise exception 'Cannot revoke the final eligible platform administrator' using errcode='22023';
    end if;
    update app_private.platform_admins a set revoked_at=now() where a.user_id=target_user and a.revoked_at is null;
  else
    raise exception 'Unknown grant action' using errcode='22023';
  end if;
  if not found then raise exception 'No grant change applied' using errcode='22023'; end if;
  insert into app_private.platform_grant_history(operator_id,target_id,action,reason)
    values(operator_user,target_user,grant_action,btrim(change_reason));
end; $$;
revoke all on function app_private.manage_platform_grant(uuid,uuid,text,text) from public,anon,authenticated,service_role;
