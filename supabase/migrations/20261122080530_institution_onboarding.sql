create extension if not exists pgcrypto with schema extensions;

alter table public.student_records
  add column intended_email text check (intended_email = lower(btrim(intended_email)) and length(intended_email) <= 254),
  add column record_status text not null default 'active' check (record_status in ('active', 'inactive'));
alter table public.institution_memberships add column organization_unit_id uuid,
  add foreign key (institution_id, organization_unit_id) references public.organization_units (institution_id, id);
create index memberships_unit on public.institution_memberships (institution_id, organization_unit_id);

-- Keep roster email private. Existing tenant and student policies still filter visible rows.
revoke select on public.student_records from authenticated;
grant select (id, institution_id, membership_id, organization_unit_id, admission_number,
  normalized_admission_number, display_name, record_status, created_at, updated_at)
  on public.student_records to authenticated;

create table app_private.application_keys (
  singleton boolean primary key default true check (singleton),
  tracking_key bytea not null default extensions.gen_random_bytes(32),
  mail_key text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into app_private.application_keys default values;

create table app_private.institution_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id),
  request_id uuid not null,
  payload jsonb not null,
  institution_name text not null,
  institution_type text not null,
  contact_email text not null,
  address text not null,
  representative_name text not null,
  representative_email text not null,
  website text,
  evidence text,
  tracking_hash bytea not null unique,
  status text not null default 'submitted'
    check (status in ('submitted','under_review','additional_information_requested','approved','rejected')),
  institution_id uuid unique references public.institutions(id),
  created_at timestamptz not null default now(),
  unique (applicant_id, request_id)
);
create unique index applications_active_name_contact on app_private.institution_applications
  (lower(institution_name), contact_email) where status <> 'rejected';
create index applications_queue on app_private.institution_applications (status, created_at);

create table app_private.application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references app_private.institution_applications(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  action text not null check (action in ('under_review','additional_information_requested','approved','rejected','submitted')),
  reason text,
  created_at timestamptz not null default now(),
  unique (application_id, request_id)
);
create index application_review_history on app_private.application_reviews (application_id, created_at);

create table app_private.verification_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references app_private.institution_applications(id),
  uploaded_by uuid not null references auth.users(id),
  object_key text not null unique default (gen_random_uuid()::text),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  bytes integer not null check (bytes between 1 and 5242880),
  status text not null default 'reserved' check (status in ('reserved','quarantined','rejected','clean')),
  expires_at timestamptz not null default now() + interval '10 minutes',
  created_at timestamptz not null default now()
);

create table app_private.onboarding_invitations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid,
  organization_unit_id uuid,
  role_id uuid not null references public.roles(id),
  recipient text not null check (recipient = lower(btrim(recipient)) and length(recipient) <= 254),
  display_name text not null,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (institution_id, student_id) references public.student_records (institution_id, id),
  foreign key (institution_id, organization_unit_id) references public.organization_units (institution_id, id),
  check ((accepted_at is null) = (accepted_by is null)),
  check (accepted_at is null or revoked_at is null)
);
create unique index onboarding_invite_active on app_private.onboarding_invitations
  (institution_id, recipient, role_id) where accepted_at is null and revoked_at is null;
create index onboarding_invite_student on app_private.onboarding_invitations (institution_id, student_id);

create table app_private.onboarding_audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  actor_id uuid not null references auth.users(id),
  subject_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);
create index onboarding_audit_tenant on app_private.onboarding_audit(institution_id, created_at);

create table app_private.onboarding_outbox (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null unique references app_private.onboarding_invitations(id),
  ciphertext bytea,
  attempts integer not null default 0,
  claimed_until timestamptz,
  lease_id uuid,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index onboarding_outbox_ready on app_private.onboarding_outbox(created_at)
  where sent_at is null and ciphertext is not null;

create table app_private.onboarding_batches (
  institution_id uuid not null references public.institutions(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  rows_hash bytea not null,
  result jsonb not null,
  primary key (institution_id, actor_id, request_id)
);
create table app_private.onboarding_rate (
  bucket text not null,
  window_start timestamptz not null,
  attempts integer not null,
  primary key (bucket, window_start)
);

insert into public.permissions(code) values ('onboarding.manage');
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r,public.permissions p
where r.code='institution-admin' and p.code='onboarding.manage';

create function app_private.onboarding_email(value text) returns text
language plpgsql immutable set search_path='' as $$
declare normalized text := lower(btrim(value));
begin
  if normalized is null or length(normalized)>254 or normalized !~ '^[a-z0-9][a-z0-9._+%-]*@[a-z0-9]+([.-][a-z0-9]+)*\.[a-z]{2,63}$' then
    raise exception 'A valid email is required' using errcode='22023';
  end if;
  return normalized;
end; $$;
create function app_private.onboarding_text(value text, maximum integer) returns text
language plpgsql immutable set search_path='' as $$
begin
  if value is null or length(btrim(value)) not between 1 and maximum then
    raise exception 'A required field is missing or too long' using errcode='22023';
  end if;
  return btrim(value);
end; $$;
create function app_private.onboarding_rate_limit(scope text, maximum integer) returns boolean
language sql set search_path='' as $$
  with changed as (
    insert into app_private.onboarding_rate(bucket,window_start,attempts)
      values(scope,date_trunc('minute',statement_timestamp()),1)
    on conflict(bucket,window_start) do update set attempts=app_private.onboarding_rate.attempts+1
    returning attempts
  ) select attempts<=maximum from changed;
$$;

create function app_private.issue_onboarding_invite(tenant uuid, email text, name text, role_code text,
  student uuid, unit uuid) returns uuid
language plpgsql set search_path='' as $$
declare
  invitation uuid;
  secret text := encode(extensions.gen_random_bytes(32),'hex');
  role_ref uuid;
begin
  select id into strict role_ref from public.roles where code=role_code;
  update app_private.onboarding_invitations
    set revoked_at=now()
    where institution_id=tenant and recipient=email and role_id=role_ref
      and accepted_at is null and revoked_at is null;
  insert into app_private.onboarding_invitations
    (institution_id,recipient,display_name,role_id,student_id,organization_unit_id,token_hash,expires_at)
    values(tenant,email,name,role_ref,student,unit,extensions.digest(secret,'sha256'),now()+interval '48 hours')
    returning id into invitation;
  insert into app_private.onboarding_outbox(invitation_id,ciphertext)
    select invitation,extensions.pgp_sym_encrypt(secret,mail_key) from app_private.application_keys;
  insert into app_private.onboarding_audit(institution_id,actor_id,subject_id,action)
    values(tenant,auth.uid(),invitation,'invitation.issued');
  return invitation;
end; $$;

create function app_private.onboarding_request(operation text, data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
  request uuid;
  key text;
  app app_private.institution_applications%rowtype;
  review app_private.application_reviews%rowtype;
  invite app_private.onboarding_invitations%rowtype;
  learner public.student_records%rowtype;
  batch app_private.onboarding_batches%rowtype;
  verified_email text;
  action text;
  reason text;
  role_code text;
  unit uuid;
  member uuid;
  row_value jsonb;
  row_count integer := 0;
  seen text[] := array[]::text[];
  number text;
  result jsonb;
begin
  if operation = 'track' then
    -- A shared bucket caps anonymous work without trusting client-supplied headers.
    if not app_private.onboarding_rate_limit('tracking',120) then return '{"error":"Try again shortly"}'::jsonb; end if;
    key := data->>'token';
    if key is null or key !~ '^[0-9a-f]{64}$' then return '{"status":null}'::jsonb; end if;
    select to_jsonb(status) into result from app_private.institution_applications
      where tracking_hash=extensions.digest(key,'sha256');
    return jsonb_build_object('status',result);
  end if;
  if not app_private.verified_session() then
    raise exception 'Verified session required' using errcode='42501';
  end if;
  select lower(email) into verified_email from auth.users where id=actor;
  if operation = 'apply' then
    if not app_private.onboarding_rate_limit('application:'||actor,10) then return '{"error":"Try again shortly"}'::jsonb; end if;
    begin
      request := (data->>'requestId')::uuid;
      if request is null then raise exception 'Request ID required' using errcode='22023'; end if;
      perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
      select * into app from app_private.institution_applications where applicant_id=actor and request_id=request;
      if found then
        if app.payload <> data then raise exception 'Request ID reused with different inputs' using errcode='22023'; end if;
      else
        if data->>'institutionType' is null or data->>'institutionType' not in
          ('University','Polytechnic','College','Primary school','Secondary school','Other institution') then
          raise exception 'Invalid institution type' using errcode='22023';
        end if;
        if octet_length(data::text)>13000 or length(coalesce(data->>'website',''))>500
          or length(coalesce(data->>'evidence',''))>4000 then
          raise exception 'Application is too large' using errcode='22023';
        end if;
        app.id := gen_random_uuid();
        select encode(extensions.hmac(convert_to(app.id::text,'UTF8'),tracking_key,'sha256'),'hex')
          into key from app_private.application_keys;
        insert into app_private.institution_applications
          (id,applicant_id,request_id,payload,institution_name,institution_type,contact_email,address,
           representative_name,representative_email,website,evidence,tracking_hash)
          values(app.id,actor,request,data,app_private.onboarding_text(data->>'name',200),data->>'institutionType',
           app_private.onboarding_email(data->>'contactEmail'),app_private.onboarding_text(data->>'address',500),
           app_private.onboarding_text(data->>'representativeName',160),app_private.onboarding_email(verified_email),
           nullif(btrim(data->>'website'),''),nullif(btrim(data->>'evidence'),''),extensions.digest(key,'sha256'))
          returning * into app;
      end if;
      select encode(extensions.hmac(convert_to(app.id::text,'UTF8'),tracking_key,'sha256'),'hex')
        into key from app_private.application_keys;
      return jsonb_build_object('trackingToken',key,'status',app.status);
    exception
      when unique_violation then return '{"error":"An application for this institution already exists"}'::jsonb;
      when data_exception then
        get stacked diagnostics reason = message_text;
        return jsonb_build_object('error',reason);
    end;
  elsif operation = 'respond' then
    request := (data->>'requestId')::uuid;
    select * into app from app_private.institution_applications
      where tracking_hash=extensions.digest(data->>'token','sha256') and applicant_id=actor for update;
    if not found or request is null then raise exception 'Application unavailable' using errcode='42501'; end if;
    if exists(select 1 from app_private.application_reviews where application_id=app.id and request_id=request) then
      return jsonb_build_object('status',app.status);
    end if;
    if app.status<>'additional_information_requested' then raise exception 'Application is not awaiting information' using errcode='22023'; end if;
    insert into app_private.application_reviews(application_id,actor_id,request_id,action,reason)
      values(app.id,actor,request,'submitted',app_private.onboarding_text(data->>'reason',2000));
    update app_private.institution_applications set status='submitted' where id=app.id;
    return '{"status":"submitted"}'::jsonb;
  elsif operation in ('review_queue','review') then
    if not app_private.is_platform_admin() then raise exception 'Platform reviewer and MFA required' using errcode='42501'; end if;
    if operation='review_queue' then
      return coalesce((select jsonb_agg(to_jsonb(a) - 'tracking_hash' - 'payload' - 'request_id' ||
          jsonb_build_object('reviews',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at),'[]')
            from app_private.application_reviews r where r.application_id=a.id)) order by a.created_at desc)
        from (select * from app_private.institution_applications order by created_at desc limit 100) a),'[]');
    end if;
    select * into app from app_private.institution_applications where id=(data->>'applicationId')::uuid for update;
    if not found then raise exception 'Application unavailable' using errcode='22023'; end if;
    request := (data->>'requestId')::uuid;
    action := data->>'action';
    reason := nullif(btrim(data->>'reason'),'');
    if request is null or action is null or action not in ('under_review','additional_information_requested','approved','rejected')
      or length(coalesce(reason,''))>2000 or (action in ('rejected','additional_information_requested') and reason is null) then
      raise exception 'Invalid review decision' using errcode='22023';
    end if;
    select * into review from app_private.application_reviews where application_id=app.id and request_id=request;
    if found then
      if review.action<>action or review.reason is distinct from reason or review.actor_id<>actor then
        raise exception 'Review request already used' using errcode='22023';
      end if;
      return jsonb_build_object('status',app.status,'institutionId',app.institution_id);
    end if;
    if app.status in ('approved','rejected') then raise exception 'Application already decided' using errcode='22023'; end if;
    if action='approved' then
      insert into public.institutions(code,name,status)
        values('SR-'||upper(substr(replace(app.id::text,'-',''),1,29)),app.institution_name,'active')
        returning id into tenant;
      insert into public.institution_settings(institution_id) values(tenant);
      perform app_private.issue_onboarding_invite(tenant,app.representative_email,app.representative_name,'institution-admin',null,null);
      insert into app_private.onboarding_audit(institution_id,actor_id,subject_id,action)
        values(tenant,actor,app.id,'application.approved');
    end if;
    insert into app_private.application_reviews(application_id,actor_id,request_id,action,reason)
      values(app.id,actor,request,action,reason);
    update app_private.institution_applications set status=action,institution_id=tenant where id=app.id;
    return jsonb_build_object('status',action,'institutionId',tenant);
  elsif operation = 'accept' then
    if not app_private.onboarding_rate_limit('accept:'||actor,20) then return '{"error":"Try again shortly"}'::jsonb; end if;
    key := data->>'token';
    if key is null or key !~ '^[0-9a-f]{64}$' then return '{"error":"Invitation unavailable"}'::jsonb; end if;
    select * into invite from app_private.onboarding_invitations where token_hash=extensions.digest(key,'sha256') for update;
    if not found or invite.accepted_at is not null or invite.revoked_at is not null or invite.expires_at<=now()
      or invite.recipient is distinct from verified_email
      or not exists(select 1 from public.institutions where id=invite.institution_id and status='active') then
      return '{"error":"Invitation unavailable"}'::jsonb;
    end if;
    if invite.student_id is not null then
      select * into learner from public.student_records where id=invite.student_id for update;
      if learner.normalized_admission_number is distinct from upper(btrim(data->>'admissionNumber'))
        or learner.intended_email is distinct from verified_email or learner.record_status<>'active' then
        return '{"error":"Invitation unavailable"}'::jsonb;
      end if;
    end if;
    insert into public.institution_memberships(institution_id,user_id,status,organization_unit_id)
      values(invite.institution_id,actor,'active',invite.organization_unit_id)
      on conflict(institution_id,user_id) do nothing;
    select m.id into member from public.institution_memberships m
      where m.institution_id=invite.institution_id and m.user_id=actor and m.status='active' for update;
    if member is null then return '{"error":"Invitation unavailable"}'::jsonb; end if;
    if invite.student_id is not null and (learner.membership_id is not null and learner.membership_id<>member
      or exists(select 1 from public.student_records s where s.institution_id=invite.institution_id
        and s.membership_id=member and s.id<>invite.student_id)) then
      return '{"error":"Invitation unavailable"}'::jsonb;
    end if;
    insert into public.profiles(user_id,display_name) values(actor,invite.display_name) on conflict(user_id) do nothing;
    insert into public.membership_roles(institution_id,membership_id,role_id)
      values(invite.institution_id,member,invite.role_id) on conflict do nothing;
    if invite.student_id is not null then update public.student_records set membership_id=member where id=invite.student_id; end if;
    update app_private.onboarding_invitations set accepted_at=now(),accepted_by=actor where id=invite.id;
    insert into app_private.onboarding_audit(institution_id,actor_id,subject_id,action)
      values(invite.institution_id,actor,invite.id,'invitation.accepted');
    return jsonb_build_object('institutionId',invite.institution_id,'membershipId',member);
  end if;

  tenant := (data->>'institutionId')::uuid;
  if tenant is null or not app_private.has_permission(tenant,'onboarding.manage') then
    raise exception 'Institution administrator and MFA required' using errcode='42501';
  end if;
  if operation in ('student_preview','student_import') then
    if jsonb_typeof(data->'rows') is distinct from 'array' or octet_length(data::text)>200000 then
      raise exception 'Invalid import data' using errcode='22023';
    end if;
    if jsonb_array_length(data->'rows') not between 1 and 100 then
      raise exception 'Import must contain 1 to 100 rows' using errcode='22023';
    end if;
    request := (data->>'requestId')::uuid;
    if operation='student_import' and request is null then raise exception 'Request ID required' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(tenant::text,0));
    if operation='student_import' then
      select * into batch from app_private.onboarding_batches where institution_id=tenant and actor_id=actor and request_id=request;
      if found then
        if batch.rows_hash<>extensions.digest((data->'rows')::text,'sha256') then raise exception 'Import request already used' using errcode='22023'; end if;
        return batch.result;
      end if;
    end if;
    result := '[]'::jsonb;
    for row_value in select value from jsonb_array_elements(data->'rows') loop
      row_count := row_count+1;
      begin
        if jsonb_typeof(row_value->'admissionNumber') is distinct from 'string' then
          raise exception 'Admission number must be text' using errcode='22023';
        end if;
        number := upper(app_private.onboarding_text(row_value->>'admissionNumber',80));
        key := app_private.onboarding_email(row_value->>'email');
        perform app_private.onboarding_text(row_value->>'name',160);
        unit := nullif(row_value->>'unitId','')::uuid;
        if unit is not null and not exists(select 1 from public.organization_units where id=unit and institution_id=tenant and active) then
          raise exception 'Invalid organizational unit' using errcode='22023';
        end if;
        if number=any(seen) or exists(select 1 from public.student_records where institution_id=tenant and normalized_admission_number=number) then
          raise exception 'Duplicate admission number' using errcode='22023';
        end if;
        if ('email:'||key)=any(seen) or exists(select 1 from public.student_records where institution_id=tenant and intended_email=key) then
          raise exception 'Duplicate student email' using errcode='22023';
        end if;
        seen:=array_append(array_append(seen,number),'email:'||key);
      exception when data_exception then
        get stacked diagnostics reason = message_text;
        result := result || jsonb_build_array(jsonb_build_object('row',row_count,'error',reason));
      end;
    end loop;
    if operation='student_preview' or jsonb_array_length(result)>0 then
      return jsonb_build_object('total',row_count,'errors',result,'created',0);
    end if;
    for row_value in select value from jsonb_array_elements(data->'rows') loop
      insert into public.student_records(institution_id,organization_unit_id,admission_number,display_name,intended_email)
        values(tenant,nullif(row_value->>'unitId','')::uuid,btrim(row_value->>'admissionNumber'),
         btrim(row_value->>'name'),app_private.onboarding_email(row_value->>'email')) returning * into learner;
      perform app_private.issue_onboarding_invite(tenant,learner.intended_email,learner.display_name,'student',learner.id,learner.organization_unit_id);
    end loop;
    result := jsonb_build_object('total',row_count,'errors','[]'::jsonb,'created',row_count);
    insert into app_private.onboarding_batches(institution_id,actor_id,request_id,rows_hash,result)
      values(tenant,actor,request,extensions.digest((data->'rows')::text,'sha256'),result);
    return result;
  elsif operation='staff_invite' then
    role_code:=data->>'role';
    if role_code is null or role_code not in ('officer','institution-admin') then
      raise exception 'Invalid staff role' using errcode='42501';
    end if;
    key:=app_private.onboarding_email(data->>'email');
    if key=verified_email then raise exception 'Self-invitation is not allowed' using errcode='42501'; end if;
    unit:=nullif(data->>'unitId','')::uuid;
    if unit is not null and not exists(select 1 from public.organization_units where id=unit and institution_id=tenant and active) then
      raise exception 'Invalid organizational unit' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(tenant::text,0));
    return jsonb_build_object('invitationId',app_private.issue_onboarding_invite(tenant,key,
      app_private.onboarding_text(data->>'name',160),role_code,null,unit));
  elsif operation='invitations' then
    return coalesce((select jsonb_agg(to_jsonb(i) - 'token_hash' order by i.created_at desc)
      from (select * from app_private.onboarding_invitations where institution_id=tenant order by created_at desc limit 100) i),'[]');
  elsif operation in ('revoke','resend') then
    perform pg_advisory_xact_lock(hashtextextended(tenant::text,0));
    select * into invite from app_private.onboarding_invitations
      where institution_id=tenant and id=(data->>'invitationId')::uuid for update;
    if not found or invite.revoked_at is not null or invite.accepted_at is not null then
      raise exception 'Invitation unavailable' using errcode='22023';
    end if;
    if operation='resend' then
      select code into strict role_code from public.roles where id=invite.role_id;
      return jsonb_build_object('invitationId',app_private.issue_onboarding_invite(tenant,invite.recipient,
        invite.display_name,role_code,invite.student_id,invite.organization_unit_id));
    end if;
    update app_private.onboarding_invitations set revoked_at=now() where id=invite.id;
    insert into app_private.onboarding_audit(institution_id,actor_id,subject_id,action)
      values(tenant,actor,invite.id,'invitation.revoked');
    return '{"ok":true}'::jsonb;
  elsif operation='suspend_membership' then
    member:=(data->>'membershipId')::uuid;
    update public.institution_memberships set status='suspended'
      where id=member and institution_id=tenant and user_id<>actor and status='active';
    if not found then raise exception 'Membership unavailable' using errcode='42501'; end if;
    insert into app_private.onboarding_audit(institution_id,actor_id,subject_id,action)
      values(tenant,actor,member,'membership.suspended');
    return '{"ok":true}'::jsonb;
  end if;
  raise exception 'Unsupported onboarding operation' using errcode='22023';
end; $$;

create function public.onboarding_request(operation text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path=''
begin atomic
  select app_private.onboarding_request(operation,data);
end;

create function app_private.onboarding_mail(lease uuid, delivered uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job app_private.onboarding_outbox%rowtype;
begin
  if delivered is not null then
    update app_private.onboarding_outbox set sent_at=now(),ciphertext=null,claimed_until=null,lease_id=null
      where id=delivered and lease_id=lease and sent_at is null;
    return jsonb_build_object('acknowledged',found);
  end if;
  select o.* into job from app_private.onboarding_outbox o join app_private.onboarding_invitations i on i.id=o.invitation_id
    where o.sent_at is null and o.ciphertext is not null and (o.claimed_until is null or o.claimed_until<=now())
      and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() and o.attempts<8
    order by o.created_at limit 1 for update of o skip locked;
  if not found then return null; end if;
  update app_private.onboarding_outbox set claimed_until=now()+interval '3 minutes',lease_id=lease,attempts=attempts+1 where id=job.id;
  return (select jsonb_build_object('id',job.id,'recipient',i.recipient,
    'token',extensions.pgp_sym_decrypt(job.ciphertext,k.mail_key))
    from app_private.onboarding_invitations i cross join app_private.application_keys k where i.id=job.invitation_id);
end; $$;
create function public.onboarding_mail(lease uuid,delivered uuid default null) returns jsonb
language sql security invoker set search_path=''
begin atomic
  select app_private.onboarding_mail(lease,delivered);
end;

create function app_private.onboarding_maintenance() returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from app_private.onboarding_rate where window_start < now()-interval '1 day';
  update app_private.onboarding_outbox o set ciphertext=null,claimed_until=null,lease_id=null
    from app_private.onboarding_invitations i
    where i.id=o.invitation_id and o.ciphertext is not null and (i.accepted_at is not null or i.revoked_at is not null or i.expires_at<=now());
  -- Upload authorization is disabled until a scanner exists. Only empty reservations are cleaned here.
  delete from app_private.verification_documents where status='reserved' and expires_at<now();
end; $$;
create function public.onboarding_maintenance() returns void
language sql security invoker set search_path=''
begin atomic
  select app_private.onboarding_maintenance();
end;

do $$
declare relation text;
begin
  foreach relation in array array['application_keys','institution_applications','application_reviews',
    'verification_documents','onboarding_invitations','onboarding_audit','onboarding_outbox','onboarding_batches','onboarding_rate']
  loop
    execute format('alter table app_private.%I enable row level security',relation);
    execute format('revoke all on app_private.%I from public, anon, authenticated, service_role',relation);
  end loop;
  if to_regclass('storage.buckets') is not null then
    execute $sql$insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values('institution-verification','institution-verification',false,5242880,
        array['application/pdf','image/jpeg','image/png','image/webp'])
      on conflict(id) do nothing$sql$;
  end if;
end; $$;

revoke all on function app_private.onboarding_email(text), app_private.onboarding_text(text,integer),
  app_private.onboarding_rate_limit(text,integer), app_private.issue_onboarding_invite(uuid,text,text,text,uuid,uuid),
  app_private.onboarding_request(text,jsonb), public.onboarding_request(text,jsonb),
  app_private.onboarding_mail(uuid,uuid), public.onboarding_mail(uuid,uuid),
  app_private.onboarding_maintenance(), public.onboarding_maintenance() from public, anon, authenticated, service_role;
grant execute on function app_private.onboarding_request(text,jsonb), public.onboarding_request(text,jsonb) to anon, authenticated;
grant execute on function app_private.onboarding_mail(uuid,uuid), public.onboarding_mail(uuid,uuid),
  app_private.onboarding_maintenance(), public.onboarding_maintenance() to service_role;
