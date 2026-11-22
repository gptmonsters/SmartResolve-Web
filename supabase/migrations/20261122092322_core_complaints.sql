alter table public.institution_settings add column reopening_window_days integer not null default 14
  check (reopening_window_days between 0 and 365);
grant update (reopening_window_days) on public.institution_settings to authenticated;

create table app_private.complaint_categories (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null check (length(btrim(name)) between 1 and 100),
  active boolean not null default true,
  unique (institution_id,id),
  unique (institution_id,name)
);
create table app_private.complaints (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  category_id uuid not null,
  organization_unit_id uuid not null,
  tracking_reference text not null check (tracking_reference ~ '^SR-[0-9A-F]{20}$'),
  title text not null check (length(btrim(title)) between 1 and 150),
  description text not null check (length(btrim(description)) between 1 and 5000),
  confidential boolean not null,
  suggested_priority text not null check(suggested_priority in ('low','normal','high','urgent')),
  effective_priority text check(effective_priority in ('low','normal','high','urgent')),
  status text not null default 'submitted' check (status in
    ('submitted','under_review','assigned','in_progress','resolution_submitted','closed','reopened')),
  version integer not null default 1 check (version > 0),
  resolution_cycle integer not null default 1 check (resolution_cycle > 0),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id,id),
  unique (institution_id,tracking_reference),
  foreign key (institution_id,category_id) references app_private.complaint_categories(institution_id,id),
  foreign key (institution_id,organization_unit_id) references public.organization_units(institution_id,id),
  check ((status='closed') = (closed_at is not null))
);
create index complaints_queue on app_private.complaints(institution_id,status,updated_at desc,id);
create index complaints_category on app_private.complaints(institution_id,category_id);
create index complaints_unit on app_private.complaints(institution_id,organization_unit_id);

create table app_private.complaint_identities (
  complaint_id uuid primary key,
  institution_id uuid not null,
  student_membership_id uuid not null,
  submission_request_id uuid not null,
  submission_hash bytea not null,
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id),
  foreign key(institution_id,student_membership_id) references public.institution_memberships(institution_id,id),
  unique(institution_id,student_membership_id,submission_request_id)
);

create table app_private.complaint_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  officer_membership_id uuid not null,
  assigned_by uuid not null references auth.users(id),
  reason text,
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id),
  foreign key(institution_id,officer_membership_id) references public.institution_memberships(institution_id,id)
);
create unique index complaint_current_assignment on app_private.complaint_assignments(institution_id,complaint_id) where ended_at is null;
create index complaint_officer_cases on app_private.complaint_assignments(institution_id,officer_membership_id,complaint_id) where ended_at is null;
create index complaint_assignment_case on app_private.complaint_assignments(institution_id,complaint_id,assigned_at);

create table app_private.complaint_status_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  actor_id uuid not null references auth.users(id),
  actor_role text not null check(actor_role in ('student','officer','institution_admin')),
  action text not null,
  from_status text,
  to_status text not null,
  reason text,
  resolution_cycle integer not null,
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id)
);
create index complaint_events_case on app_private.complaint_status_events(institution_id,complaint_id,created_at,id);

create table app_private.complaint_messages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  actor_id uuid not null references auth.users(id),
  author_role text not null check(author_role in ('student','officer','institution_admin')),
  body text not null check(length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id)
);
create index complaint_messages_case on app_private.complaint_messages(institution_id,complaint_id,created_at,id);

create table app_private.complaint_internal_notes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  actor_id uuid not null references auth.users(id),
  body text not null check(length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id)
);
create index complaint_notes_case on app_private.complaint_internal_notes(institution_id,complaint_id,created_at,id);

create table app_private.complaint_resolutions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  cycle integer not null check (cycle>0),
  submitted_by uuid not null references auth.users(id),
  summary text not null check(length(btrim(summary)) between 1 and 5000),
  status text not null default 'proposed' check(status in ('proposed','accepted','returned')),
  reviewed_by uuid references auth.users(id),
  review_reason text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id) references app_private.complaints(institution_id,id),
  unique(institution_id,complaint_id,cycle,id),
  check ((status='proposed' and reviewed_by is null and reviewed_at is null)
    or (status<>'proposed' and reviewed_by is not null and reviewed_at is not null))
);
create unique index complaint_one_resolution_pending on app_private.complaint_resolutions(institution_id,complaint_id) where status='proposed';
create unique index complaint_one_resolution_per_cycle on app_private.complaint_resolutions(institution_id,complaint_id,cycle) where status='accepted';

create table app_private.complaint_feedback (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  cycle integer not null,
  resolution_id uuid not null,
  rating integer not null check(rating between 1 and 5),
  comment text check(length(comment)<=2000),
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id,cycle,resolution_id)
    references app_private.complaint_resolutions(institution_id,complaint_id,cycle,id),
  unique(institution_id,complaint_id,cycle)
);
create table app_private.reopening_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  complaint_id uuid not null,
  cycle integer not null,
  resolution_id uuid not null,
  reason text not null check(length(btrim(reason)) between 1 and 2000),
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  decided_by uuid references auth.users(id),
  decision_reason text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(institution_id,complaint_id,cycle,resolution_id)
    references app_private.complaint_resolutions(institution_id,complaint_id,cycle,id),
  check ((status='pending' and decided_by is null and decided_at is null)
    or (status<>'pending' and decided_by is not null and decided_at is not null))
);
create unique index complaint_one_open_reopening on app_private.reopening_requests(institution_id,complaint_id) where status='pending';
create index reopening_case on app_private.reopening_requests(institution_id,complaint_id,created_at);

create table app_private.complaint_identity_grants (
  institution_id uuid not null,
  membership_id uuid not null,
  granted_at timestamptz not null default now(),
  primary key(institution_id,membership_id),
  foreign key(institution_id,membership_id) references public.institution_memberships(institution_id,id) on delete cascade
);

insert into public.permissions(code) values ('complaints.submit'),('complaints.work'),('complaints.manage');
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r cross join public.permissions p
where (r.code,p.code) in (('student','complaints.submit'),('officer','complaints.work'),('institution-admin','complaints.manage'));

create function app_private.seed_complaint_categories() returns trigger
language plpgsql set search_path='' as $$
begin
  insert into app_private.complaint_categories(institution_id,name)
  select new.id,entry.name from unnest(array['Academic','Facilities','Student welfare','Administration','Other']) as entry(name);
  return new;
end; $$;
create trigger institution_complaint_categories after insert on public.institutions
for each row execute function app_private.seed_complaint_categories();
insert into app_private.complaint_categories(institution_id,name)
select i.id, entry.name from public.institutions i
cross join unnest(array['Academic','Facilities','Student welfare','Administration','Other']) as entry(name);

create function app_private.complaint_history_immutable() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Complaint event history is append-only' using errcode='42501';
end; $$;
create trigger complaint_events_append_only before update or delete on app_private.complaint_status_events
for each row execute function app_private.complaint_history_immutable();

-- Only these projections are available to application users. Never serialize raw actor or identity rows.
create function app_private.complaint_visible(tenant uuid, case_id uuid, member uuid, is_admin boolean,
  is_student boolean, is_officer boolean) returns boolean
language sql stable set search_path='' as $$
  select is_admin or (is_student and exists(
    select 1 from app_private.complaint_identities x where x.institution_id=tenant and x.complaint_id=case_id and x.student_membership_id=member
  )) or (is_officer and exists(
    select 1 from app_private.complaint_assignments a where a.institution_id=tenant and a.complaint_id=case_id
      and a.officer_membership_id=member and a.ended_at is null
  ));
$$;

create function app_private.complaint_request(operation text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
  member uuid;
  is_admin boolean;
  is_student boolean;
  is_officer boolean;
  owns_case boolean;
  handles_case boolean;
  actor_role text;
  case_id uuid;
  current_case app_private.complaints%rowtype;
  assignment app_private.complaint_assignments%rowtype;
  resolution_row app_private.complaint_resolutions%rowtype;
  reopen_row app_private.reopening_requests%rowtype;
  identity_row app_private.complaint_identities%rowtype;
  target_member uuid;
  request_id uuid;
  payload_hash bytea;
  category uuid;
  unit uuid;
  priority text;
  event_reason text;
  text_body text;
  case_title text;
  confidence boolean;
  state_before text;
  status_after text;
  days integer;
  rating_value integer;
  result jsonb;
  workspace text;
begin
  if not app_private.verified_session() then
    raise exception 'Verified session required' using errcode='42501';
  end if;
  if jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>30000 then
    raise exception 'Invalid complaint request' using errcode='22023';
  end if;
  tenant := (data->>'institutionId')::uuid;
  if tenant is null or not app_private.active_member(tenant) then
    raise exception 'Complaint workspace unavailable' using errcode='42501';
  end if;
  select m.id into strict member from public.institution_memberships m where m.institution_id=tenant and m.user_id=actor;
  is_admin := app_private.has_permission(tenant,'complaints.manage');
  is_student := app_private.has_permission(tenant,'complaints.submit');
  is_officer := app_private.has_permission(tenant,'complaints.work');
  if not (is_admin or is_student or is_officer) then
    raise exception 'Complaint workspace unavailable' using errcode='42501';
  end if;
  workspace:=data->>'workspace';
  if operation in ('list','detail') and workspace is not null then
    if workspace not in ('student','officer','institution-admin')
      or (workspace='student' and not is_student) or (workspace='officer' and not is_officer)
      or (workspace='institution-admin' and not is_admin) then
      raise exception 'Complaint workspace unavailable' using errcode='42501';
    end if;
    is_admin:=is_admin and workspace='institution-admin';
    is_student:=is_student and workspace='student';
    is_officer:=is_officer and workspace='officer';
  end if;

  if operation='options' then
    return jsonb_build_object('canSubmit',is_student,'canManage',is_admin,'canWork',is_officer,
      'canReveal',is_admin and exists(select 1 from app_private.complaint_identity_grants g
        where g.institution_id=tenant and g.membership_id=member),
      'reopeningDays',coalesce((select reopening_window_days from public.institution_settings where institution_id=tenant),14),
      'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.name)
        from app_private.complaint_categories c where c.institution_id=tenant and c.active),'[]'),
      'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name) order by u.name)
        from public.organization_units u where u.institution_id=tenant and u.active),'[]'),
      'officers',case when is_admin then coalesce((select jsonb_agg(jsonb_build_object('id',m.id,
         'name',coalesce(p.display_name,'Officer '||left(m.id::text,8))) order by p.display_name,m.id)
        from public.institution_memberships m left join public.profiles p on p.user_id=m.user_id
        where m.institution_id=tenant and m.status='active' and exists(
          select 1 from public.membership_roles mr join public.roles r on r.id=mr.role_id
          where mr.institution_id=tenant and mr.membership_id=m.id and r.code='officer')
        and exists(select 1 from auth.users u where u.id=m.user_id and u.email_confirmed_at is not null
          and (u.banned_until is null or u.banned_until<=now()))),'[]') else '[]'::jsonb end
    );
  elsif operation='list' then
    return coalesce((select jsonb_agg(to_jsonb(items) order by updated_at desc,id)
      from (select c.id,c.title,c.tracking_reference,c.status,c.category_id,c.organization_unit_id,c.effective_priority,c.updated_at
        from app_private.complaints c where c.institution_id=tenant
          and app_private.complaint_visible(tenant,c.id,member,is_admin,is_student,is_officer)
          and (nullif(data->>'status','') is null or c.status=data->>'status')
          and (nullif(data->>'categoryId','') is null or c.category_id::text=data->>'categoryId')
          and (nullif(data->>'unitId','') is null or c.organization_unit_id::text=data->>'unitId')
          and (nullif(data->>'priority','') is null or c.effective_priority=data->>'priority')
        order by c.updated_at desc,c.id limit 50
        offset greatest(0,least(5000,coalesce((data->>'offset')::integer,0)))) items),'[]');
  elsif operation='reopening_window' then
    if not is_admin then raise exception 'Complaint administrator and MFA required' using errcode='42501'; end if;
    days := (data->>'days')::integer;
    if days is null or days not between 0 and 365 then raise exception 'Invalid reopening window' using errcode='22023'; end if;
    insert into public.institution_settings(institution_id,reopening_window_days) values(tenant,days)
      on conflict(institution_id) do update set reopening_window_days=excluded.reopening_window_days;
    return jsonb_build_object('reopeningDays',days);
  elsif operation='submit_complaint' then
    if not is_student or not exists(select 1 from public.student_records s
      where s.institution_id=tenant and s.membership_id=member and s.record_status='active') then
      raise exception 'Active student record required' using errcode='42501';
    end if;
    request_id := (data->>'requestId')::uuid;
    if request_id is null then raise exception 'Request ID required' using errcode='22023'; end if;
    category := (data->>'categoryId')::uuid;
    unit := (data->>'unitId')::uuid;
    priority := data->>'priority';
    case_title := app_private.onboarding_text(data->>'title',150);
    text_body := app_private.onboarding_text(data->>'description',5000);
    if jsonb_typeof(data->'confidential') is distinct from 'boolean' or priority is null
      or priority not in ('low','normal','high','urgent') then
      raise exception 'Invalid priority or confidentiality option' using errcode='22023';
    end if;
    confidence := (data->>'confidential')::boolean;
    payload_hash := extensions.digest(jsonb_build_array(category,unit,priority,case_title,text_body,confidence)::text,'sha256');
    perform pg_advisory_xact_lock(hashtextextended(tenant::text||member::text||request_id::text,0));
    select x.* into identity_row from app_private.complaint_identities x where x.institution_id=tenant
      and x.student_membership_id=member and x.submission_request_id=request_id;
    if found then
      if payload_hash<>identity_row.submission_hash then
        raise exception 'Request ID reused with different inputs' using errcode='22023';
      end if;
      select * into strict current_case from app_private.complaints where id=identity_row.complaint_id;
      return jsonb_build_object('id',current_case.id,'trackingReference',current_case.tracking_reference);
    end if;
    if not exists(select 1 from app_private.complaint_categories c where c.institution_id=tenant and c.id=category and c.active)
      or not exists(select 1 from public.organization_units u where u.institution_id=tenant and u.id=unit and u.active) then
      raise exception 'Category or organizational unit unavailable' using errcode='22023';
    end if;
    insert into app_private.complaints(institution_id,category_id,organization_unit_id,tracking_reference,title,
      description,confidential,suggested_priority) values(tenant,category,unit,
      'SR-'||upper(encode(extensions.gen_random_bytes(10),'hex')),case_title,text_body,confidence,priority)
      returning * into current_case;
    insert into app_private.complaint_identities(complaint_id,institution_id,student_membership_id,submission_request_id,submission_hash)
      values(current_case.id,tenant,member,request_id,payload_hash);
    insert into app_private.complaint_status_events(institution_id,complaint_id,actor_id,actor_role,action,to_status,resolution_cycle)
      values(tenant,current_case.id,actor,'student','submit_complaint','submitted',1);
    return jsonb_build_object('id',current_case.id,'trackingReference',current_case.tracking_reference);
  end if;

  case_id := (data->>'complaintId')::uuid;
  -- Use the same denial for absent and invisible complaints. Authorize again after the lock.
  if not app_private.complaint_visible(tenant,case_id,member,is_admin,is_student,is_officer) then
    raise exception 'Complaint unavailable' using errcode='42501';
  end if;
  if operation='detail' then
    select c.* into current_case from app_private.complaints c where c.institution_id=tenant and c.id=case_id;
  else
    select c.* into current_case from app_private.complaints c where c.institution_id=tenant and c.id=case_id for update;
  end if;
  if not found or not app_private.active_member(tenant,member) then
    raise exception 'Complaint unavailable' using errcode='42501';
  end if;
  is_admin := app_private.has_permission(tenant,'complaints.manage')
    and (operation<>'detail' or workspace is null or workspace='institution-admin');
  is_student := app_private.has_permission(tenant,'complaints.submit')
    and (operation<>'detail' or workspace is null or workspace='student');
  is_officer := app_private.has_permission(tenant,'complaints.work')
    and (operation<>'detail' or workspace is null or workspace='officer');
  if not app_private.complaint_visible(tenant,case_id,member,is_admin,is_student,is_officer) then
    raise exception 'Complaint unavailable' using errcode='42501';
  end if;
  select a.* into assignment from app_private.complaint_assignments a where a.institution_id=tenant
    and a.complaint_id=case_id and a.ended_at is null;
  owns_case := is_student and exists(select 1 from app_private.complaint_identities x where x.institution_id=tenant
    and x.complaint_id=case_id and x.student_membership_id=member);
  handles_case := is_officer and coalesce(assignment.officer_membership_id=member,false);

  if operation='detail' then
    return jsonb_build_object(
      'complaint',to_jsonb(current_case),
      'viewer',jsonb_build_object('owner',owns_case,'officer',handles_case,'admin',is_admin),
      'identifiedStudent',case when not current_case.confidential and (is_admin or handles_case) then (
        select s.display_name from app_private.complaint_identities x join public.student_records s
          on s.institution_id=x.institution_id and s.membership_id=x.student_membership_id
        where x.complaint_id=case_id) else null end,
      'timeline',coalesce((select jsonb_agg(to_jsonb(e) - 'actor_id' - 'institution_id' - 'complaint_id' - 'reason'
        order by e.created_at,e.id) from app_private.complaint_status_events e where e.complaint_id=case_id
        and e.action not in ('reveal_confidential_identity','add_internal_note')),'[]'),
      'messages',coalesce((select jsonb_agg(to_jsonb(m) - 'actor_id' - 'institution_id' - 'complaint_id'
        order by m.created_at,m.id) from app_private.complaint_messages m where m.complaint_id=case_id),'[]'),
      'notes',case when is_admin or handles_case then coalesce((select jsonb_agg(to_jsonb(n) - 'actor_id'
        - 'institution_id' - 'complaint_id' order by n.created_at,n.id) from app_private.complaint_internal_notes n
        where n.complaint_id=case_id),'[]') else '[]'::jsonb end,
      'assignments',case when is_admin or handles_case then coalesce((select jsonb_agg(jsonb_build_object(
        'id',a.id,'officer',coalesce(p.display_name,'Officer '||left(a.officer_membership_id::text,8)),
        'assigned_at',a.assigned_at,'ended_at',a.ended_at,'reason',a.reason) order by a.assigned_at,a.id)
        from app_private.complaint_assignments a join public.institution_memberships m
          on m.institution_id=a.institution_id and m.id=a.officer_membership_id
        left join public.profiles p on p.user_id=m.user_id where a.complaint_id=case_id),'[]') else '[]'::jsonb end,
      'resolutions',coalesce((select jsonb_agg(to_jsonb(r) - 'submitted_by' - 'reviewed_by' - 'institution_id'
        - 'complaint_id' order by r.created_at,r.id) from app_private.complaint_resolutions r where r.complaint_id=case_id
        and (is_admin or handles_case or r.status='accepted')),'[]'),
      'feedback',coalesce((select jsonb_agg(to_jsonb(f)-'institution_id'-'complaint_id' order by f.cycle)
        from app_private.complaint_feedback f where f.complaint_id=case_id and (owns_case or is_admin)),'[]'),
      'reopening',coalesce((select jsonb_agg(to_jsonb(r)-'decided_by'-'institution_id'-'complaint_id'
        order by r.created_at,r.id) from app_private.reopening_requests r where r.complaint_id=case_id
        and (owns_case or is_admin)),'[]')
    );
  elsif operation='reveal_confidential_identity' then
    if not current_case.confidential or not is_admin or not exists(
      select 1 from app_private.complaint_identity_grants g where g.institution_id=tenant and g.membership_id=member) then
      raise exception 'Identity reveal unavailable' using errcode='42501';
    end if;
    event_reason:=app_private.onboarding_text(data->>'reason',1000);
    select jsonb_build_object('displayName',s.display_name,'admissionNumber',s.admission_number) into result
      from app_private.complaint_identities x join public.student_records s
        on s.institution_id=x.institution_id and s.membership_id=x.student_membership_id
      where x.institution_id=tenant and x.complaint_id=case_id;
    if result is null then raise exception 'Identity reveal unavailable' using errcode='42501'; end if;
    insert into app_private.complaint_status_events(institution_id,complaint_id,actor_id,actor_role,action,
      from_status,to_status,reason,resolution_cycle)
      values(tenant,case_id,actor,'institution_admin',operation,current_case.status,current_case.status,event_reason,current_case.resolution_cycle);
    return result;
  end if;

  if (data->>'version')::integer is distinct from current_case.version then
    raise exception 'Complaint changed. Refresh before trying again.' using errcode='PT409';
  end if;
  state_before:=current_case.status;
  status_after:=state_before;

  if operation in ('review_complaint','confirm_complaint_priority','assign_complaint','approve_complaint_closure',
    'reject_complaint_resolution','decide_complaint_reopening') then
    if not is_admin then raise exception 'Complaint administrator and MFA required' using errcode='42501'; end if;
    actor_role:='institution_admin';
  elsif operation in ('start_complaint_work','add_progress','submit_resolution') then
    if not handles_case then raise exception 'Active officer assignment required' using errcode='42501'; end if;
    actor_role:='officer';
  elsif operation in ('submit_feedback','request_complaint_reopening') then
    if not owns_case then raise exception 'Complaint owner required' using errcode='42501'; end if;
    actor_role:='student';
  elsif operation='add_complaint_message' then
    if not (owns_case or handles_case or is_admin) then raise exception 'Message access denied' using errcode='42501'; end if;
    actor_role:=case when owns_case then 'student' when handles_case then 'officer' else 'institution_admin' end;
  elsif operation='add_internal_note' then
    if not (handles_case or is_admin) or owns_case then raise exception 'Internal note access denied' using errcode='42501'; end if;
    actor_role:=case when handles_case then 'officer' else 'institution_admin' end;
  else
    raise exception 'Unsupported complaint operation' using errcode='22023';
  end if;

  if operation='review_complaint' and state_before='submitted' then
    status_after:='under_review';
  elsif operation='confirm_complaint_priority' and state_before<>'closed' then
    priority:=data->>'priority';
    if priority is null or priority not in ('low','normal','high','urgent') then raise exception 'Invalid priority' using errcode='22023'; end if;
    event_reason:='Priority set to '||priority;
    update app_private.complaints set effective_priority=priority where id=case_id;
  elsif operation='assign_complaint' and state_before in ('submitted','under_review','assigned','in_progress','reopened') then
    target_member:=(data->>'officerId')::uuid;
    if target_member is null or target_member=assignment.officer_membership_id or not exists(
      select 1 from public.institution_memberships m join auth.users u on u.id=m.user_id
      join public.membership_roles mr on mr.institution_id=m.institution_id and mr.membership_id=m.id
      join public.roles r on r.id=mr.role_id where m.id=target_member and m.institution_id=tenant
        and m.status='active' and r.code='officer' and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until<=now())
    ) then raise exception 'Eligible officer required' using errcode='22023'; end if;
    if assignment.id is not null then
      event_reason:=app_private.onboarding_text(data->>'reason',1000);
      update app_private.complaint_assignments set ended_at=now() where id=assignment.id;
    end if;
    insert into app_private.complaint_assignments(institution_id,complaint_id,officer_membership_id,assigned_by,reason)
      values(tenant,case_id,target_member,actor,event_reason);
    status_after:='assigned';
  elsif operation='start_complaint_work' and state_before='assigned' then
    status_after:='in_progress';
  elsif operation='add_progress' and state_before='in_progress' then
    text_body:=app_private.onboarding_text(data->>'body',3000);
    insert into app_private.complaint_messages(institution_id,complaint_id,actor_id,author_role,body)
      values(tenant,case_id,actor,actor_role,text_body);
  elsif operation='add_complaint_message' and state_before<>'closed' then
    text_body:=app_private.onboarding_text(data->>'body',3000);
    insert into app_private.complaint_messages(institution_id,complaint_id,actor_id,author_role,body)
      values(tenant,case_id,actor,actor_role,text_body);
  elsif operation='add_internal_note' and state_before<>'closed' then
    text_body:=app_private.onboarding_text(data->>'body',3000);
    insert into app_private.complaint_internal_notes(institution_id,complaint_id,actor_id,body)
      values(tenant,case_id,actor,text_body);
  elsif operation='submit_resolution' and state_before='in_progress' then
    text_body:=app_private.onboarding_text(data->>'body',5000);
    insert into app_private.complaint_resolutions(institution_id,complaint_id,cycle,submitted_by,summary)
      values(tenant,case_id,current_case.resolution_cycle,actor,text_body);
    status_after:='resolution_submitted';
  elsif operation in ('approve_complaint_closure','reject_complaint_resolution') and state_before='resolution_submitted' then
    select r.* into strict resolution_row from app_private.complaint_resolutions r where r.institution_id=tenant
      and r.complaint_id=case_id and r.cycle=current_case.resolution_cycle and r.status='proposed';
    if resolution_row.submitted_by=actor or handles_case or owns_case then
      raise exception 'Independent administrator review required' using errcode='42501';
    end if;
    if operation='approve_complaint_closure' then status_after:='closed';
    else
      event_reason:=app_private.onboarding_text(data->>'reason',2000);
      status_after:='in_progress';
    end if;
    update app_private.complaint_resolutions set reviewed_by=actor,reviewed_at=now(),review_reason=event_reason,
      status=case when status_after='closed' then 'accepted' else 'returned' end where id=resolution_row.id;
  elsif operation in ('submit_feedback','request_complaint_reopening') and state_before='closed' then
    select r.* into strict resolution_row from app_private.complaint_resolutions r where r.institution_id=tenant
      and r.complaint_id=case_id and r.cycle=current_case.resolution_cycle and r.status='accepted';
    if operation='submit_feedback' then
      rating_value:=(data->>'rating')::integer;
      if rating_value is null or rating_value not between 1 and 5 or length(coalesce(data->>'comment',''))>2000 then
        raise exception 'Invalid feedback' using errcode='22023';
      end if;
      insert into app_private.complaint_feedback(institution_id,complaint_id,cycle,resolution_id,rating,comment)
        values(tenant,case_id,current_case.resolution_cycle,resolution_row.id,rating_value,nullif(btrim(data->>'comment'),''));
    else
      days:=coalesce((select reopening_window_days from public.institution_settings where institution_id=tenant),14);
      if days=0 or current_case.closed_at+make_interval(days=>days)<now() then
        raise exception 'Reopening window is closed' using errcode='22023';
      end if;
      event_reason:=app_private.onboarding_text(data->>'reason',2000);
      insert into app_private.reopening_requests(institution_id,complaint_id,cycle,resolution_id,reason)
        values(tenant,case_id,current_case.resolution_cycle,resolution_row.id,event_reason);
    end if;
  elsif operation='decide_complaint_reopening' and state_before='closed' then
    if owns_case then raise exception 'Independent administrator review required' using errcode='42501'; end if;
    select r.* into reopen_row from app_private.reopening_requests r where r.institution_id=tenant
      and r.complaint_id=case_id and r.cycle=current_case.resolution_cycle and r.status='pending';
    if not found or jsonb_typeof(data->'approved') is distinct from 'boolean' then
      raise exception 'Valid pending reopening decision required' using errcode='22023';
    end if;
    event_reason:=app_private.onboarding_text(data->>'reason',2000);
    if (data->>'approved')::boolean then
      status_after:='reopened';
      update app_private.complaint_assignments set ended_at=now() where id=assignment.id;
    end if;
    update app_private.reopening_requests set
      status=case when status_after='reopened' then 'approved' else 'rejected' end,
      decided_by=actor,decided_at=now(),decision_reason=event_reason where id=reopen_row.id;
  else
    raise exception 'Invalid complaint state transition' using errcode='22023';
  end if;

  update app_private.complaints set status=status_after,version=version+1,updated_at=now(),
    closed_at=case when status_after='closed' then coalesce(closed_at,now()) else null end,
    resolution_cycle=resolution_cycle+case when status_after='reopened' and state_before<>'reopened' then 1 else 0 end
    where id=case_id;
  insert into app_private.complaint_status_events(institution_id,complaint_id,actor_id,actor_role,action,from_status,
    to_status,reason,resolution_cycle)
    values(tenant,case_id,actor,actor_role,operation,state_before,status_after,event_reason,current_case.resolution_cycle);
  return jsonb_build_object('id',case_id,'status',status_after,'version',current_case.version+1);
end; $$;

create function public.complaint_request(operation text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path=''
begin atomic
  select app_private.complaint_request(operation,data);
end;

do $$
declare relation text;
begin
  foreach relation in array array['complaint_categories','complaints','complaint_identities','complaint_assignments',
    'complaint_status_events','complaint_messages','complaint_internal_notes','complaint_resolutions',
    'complaint_feedback','reopening_requests','complaint_identity_grants']
  loop
    execute format('alter table app_private.%I enable row level security',relation);
    execute format('revoke all on app_private.%I from public, anon, authenticated, service_role',relation);
  end loop;
end; $$;

revoke all on function app_private.seed_complaint_categories(),app_private.complaint_history_immutable(),
  app_private.complaint_visible(uuid,uuid,uuid,boolean,boolean,boolean),app_private.complaint_request(text,jsonb),
  public.complaint_request(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function app_private.complaint_request(text,jsonb),public.complaint_request(text,jsonb) to authenticated;
