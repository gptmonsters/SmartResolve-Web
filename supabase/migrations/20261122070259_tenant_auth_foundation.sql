create schema app_private;
revoke all on schema app_private from public, anon, authenticated, service_role;

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'),
  name text not null check (length(btrim(name)) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.institution_settings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null unique references public.institutions(id),
  timezone text not null default 'UTC' check (length(btrim(timezone)) between 1 and 100),
  retention_days integer not null default 365 check (retention_days between 1 and 36500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.institution_status_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  actor_user_id uuid references auth.users(id) on delete set null,
  previous_status text not null check (previous_status in ('pending', 'active', 'suspended')),
  status text not null check (status in ('pending', 'active', 'suspended') and status <> previous_status),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index institution_status_events_tenant_date on public.institution_status_events (institution_id, created_at desc);

create table public.organization_units (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  parent_id uuid,
  name text not null check (length(btrim(name)) between 1 and 160),
  unit_type text not null check (length(btrim(unit_type)) between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id, id),
  foreign key (institution_id, parent_id) references public.organization_units (institution_id, id),
  check (parent_id is distinct from id)
);
create index organization_units_parent on public.organization_units (institution_id, parent_id);

create table public.institution_memberships (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id, id),
  unique (institution_id, user_id)
);
create index institution_memberships_user on public.institution_memberships (user_id, institution_id, status);

create table public.student_records (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  membership_id uuid,
  organization_unit_id uuid,
  admission_number text not null check (length(btrim(admission_number)) between 1 and 80),
  normalized_admission_number text generated always as (upper(btrim(admission_number))) stored,
  display_name text not null check (length(btrim(display_name)) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id, id),
  unique (institution_id, normalized_admission_number),
  unique (institution_id, membership_id),
  foreign key (institution_id, membership_id) references public.institution_memberships (institution_id, id) on delete set null (membership_id),
  foreign key (institution_id, organization_unit_id) references public.organization_units (institution_id, id)
);
create index student_records_unit on public.student_records (institution_id, organization_unit_id);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('student', 'officer', 'institution-admin')),
  requires_mfa boolean not null,
  created_at timestamptz not null default now()
);
create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  created_at timestamptz not null default now()
);
create table public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id),
  permission_id uuid not null references public.permissions(id),
  created_at timestamptz not null default now(),
  unique (role_id, permission_id)
);
create index role_permissions_permission on public.role_permissions (permission_id);
create table public.membership_roles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  membership_id uuid not null,
  role_id uuid not null references public.roles(id),
  created_at timestamptz not null default now(),
  foreign key (institution_id, membership_id) references public.institution_memberships (institution_id, id) on delete cascade,
  unique (institution_id, membership_id, role_id)
);
create index membership_roles_role on public.membership_roles (role_id);

create table app_private.platform_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= granted_at)
);

insert into public.roles (code, requires_mfa) values ('student', false), ('officer', false), ('institution-admin', true);
insert into public.permissions (code) values
  ('students.read-own'), ('students.manage'), ('memberships.read'), ('units.manage'), ('settings.manage');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where (r.code = 'student' and p.code = 'students.read-own')
   or (r.code = 'institution-admin' and p.code in ('students.manage', 'memberships.read', 'units.manage', 'settings.manage'));

create function app_private.stamp_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

create trigger institutions_updated before update on public.institutions for each row execute function app_private.stamp_updated_at();
create trigger profiles_updated before update on public.profiles for each row execute function app_private.stamp_updated_at();
create trigger settings_updated before update on public.institution_settings for each row execute function app_private.stamp_updated_at();
create trigger units_updated before update on public.organization_units for each row execute function app_private.stamp_updated_at();
create trigger memberships_updated before update on public.institution_memberships for each row execute function app_private.stamp_updated_at();
create trigger students_updated before update on public.student_records for each row execute function app_private.stamp_updated_at();

-- Only trusted, signed API JWT context supplies these claims. Check current Auth rows as well
-- so a revoked session or banned account cannot continue using a still-unexpired access token.
create function app_private.verified_session() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.sessions s join auth.users u on u.id = s.user_id
    where s.id = case
      when pg_input_is_valid(auth.jwt()->>'session_id', 'uuid') then (auth.jwt()->>'session_id')::uuid
      else null
    end
      and u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
      and (s.not_after is null or s.not_after > now())
  );
$$;

-- Definer helpers read fixed tables as their owner to avoid recursive membership policies.
-- Their outputs are scoped to the identity in the signed request.
create function app_private.active_member(tenant uuid, member uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select app_private.verified_session()) and exists (
    select 1 from public.institution_memberships m join public.institutions i on i.id = m.institution_id
    where m.institution_id = tenant and m.user_id = (select auth.uid())
      and m.status = 'active' and i.status = 'active'
      and (member is null or m.id = member)
  );
$$;
create function app_private.has_permission(tenant uuid, permission_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select app_private.active_member(tenant)) and exists (
    select 1 from public.institution_memberships m
    join public.membership_roles mr on (mr.institution_id, mr.membership_id) = (m.institution_id, m.id)
    join public.roles r on r.id = mr.role_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where m.institution_id = tenant and m.user_id = (select auth.uid()) and p.code = permission_code
      and (not r.requires_mfa or (select auth.jwt()->>'aal') = 'aal2')
  );
$$;
create function app_private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()->>'aal') = 'aal2', false)
    and (select app_private.verified_session())
    and exists (select 1 from app_private.platform_admins a where a.user_id = (select auth.uid()) and a.revoked_at is null);
$$;

-- Cross-tenant operation exposed as one narrow, audited RPC. No client can provision a grant.
create function app_private.set_institution_status(tenant uuid, next_status text, change_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  old_status text;
  event_id uuid;
begin
  if not app_private.is_platform_admin() then
    raise exception 'Platform administrator authorization required' using errcode = '42501';
  end if;
  if next_status is null or next_status not in ('active', 'suspended')
    or change_reason is null or length(btrim(change_reason)) not between 1 and 1000 then
    raise exception 'Invalid status or reason' using errcode = '22023';
  end if;

  select i.status into old_status from public.institutions i where i.id = tenant for update;
  if not found or old_status = next_status or old_status = 'pending' then
    raise exception 'Institution missing or status transition invalid' using errcode = '22023';
  end if;

  update public.institutions set status = next_status where id = tenant;
  insert into public.institution_status_events (institution_id, actor_user_id, previous_status, status, reason)
    values (tenant, (select auth.uid()), old_status, next_status, btrim(change_reason))
    returning id into event_id;
  return event_id;
end;
$$;

create function public.set_institution_status(tenant uuid, next_status text, change_reason text)
returns uuid language sql security invoker set search_path = ''
begin atomic
  select app_private.set_institution_status(tenant, next_status, change_reason);
end;

alter table public.institutions enable row level security;
alter table public.institution_settings enable row level security;
alter table public.institution_status_events enable row level security;
alter table public.organization_units enable row level security;
alter table public.profiles enable row level security;
alter table public.institution_memberships enable row level security;
alter table public.student_records enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.membership_roles enable row level security;
alter table app_private.platform_admins enable row level security;

revoke all on public.institutions, public.institution_settings, public.institution_status_events,
  public.organization_units, public.profiles, public.institution_memberships, public.student_records,
  public.roles, public.permissions, public.role_permissions, public.membership_roles,
  app_private.platform_admins from public, anon, authenticated, service_role;
revoke all on all functions in schema app_private from public, anon, authenticated, service_role;
revoke all on function public.set_institution_status(uuid, text, text) from public, anon, authenticated, service_role;

grant select on public.institutions, public.institution_settings, public.organization_units,
  public.profiles, public.institution_memberships, public.student_records,
  public.roles, public.permissions, public.role_permissions, public.membership_roles to authenticated;
grant select (id, institution_id, previous_status, status, created_at)
  on public.institution_status_events to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (institution_id, timezone, retention_days), update (timezone, retention_days)
  on public.institution_settings to authenticated;
grant insert (institution_id, parent_id, name, unit_type, active), update (name, unit_type, active)
  on public.organization_units to authenticated;
grant insert (institution_id, organization_unit_id, admission_number, display_name),
  update (organization_unit_id, admission_number, display_name) on public.student_records to authenticated;
grant execute on function app_private.verified_session(), app_private.active_member(uuid, uuid),
  app_private.has_permission(uuid, text) to authenticated;
grant execute on function public.set_institution_status(uuid, text, text),
  app_private.set_institution_status(uuid, text, text) to authenticated;

create policy institution_member_select on public.institutions for select to authenticated
  using (app_private.active_member(id));
create policy settings_admin_select on public.institution_settings for select to authenticated
  using (app_private.has_permission(institution_id, 'settings.manage'));
create policy settings_admin_insert on public.institution_settings for insert to authenticated
  with check (app_private.has_permission(institution_id, 'settings.manage'));
create policy settings_admin_update on public.institution_settings for update to authenticated
  using (app_private.has_permission(institution_id, 'settings.manage'))
  with check (app_private.has_permission(institution_id, 'settings.manage'));
create policy status_events_admin_select on public.institution_status_events for select to authenticated
  using (app_private.has_permission(institution_id, 'settings.manage'));
create policy units_member_select on public.organization_units for select to authenticated
  using (app_private.active_member(institution_id) and (active or app_private.has_permission(institution_id, 'units.manage')));
create policy units_admin_insert on public.organization_units for insert to authenticated
  with check (app_private.has_permission(institution_id, 'units.manage'));
create policy units_admin_update on public.organization_units for update to authenticated
  using (app_private.has_permission(institution_id, 'units.manage'))
  with check (app_private.has_permission(institution_id, 'units.manage'));
create policy profiles_self_select on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) and (select app_private.verified_session()));
create policy profiles_self_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid()) and (select app_private.verified_session()))
  with check (user_id = (select auth.uid()) and (select app_private.verified_session()));
create policy memberships_select on public.institution_memberships for select to authenticated
  using (app_private.active_member(institution_id, id) or app_private.has_permission(institution_id, 'memberships.read'));
create policy students_select on public.student_records for select to authenticated
  using (app_private.has_permission(institution_id, 'students.manage')
    or (membership_id is not null and app_private.active_member(institution_id, membership_id)
      and app_private.has_permission(institution_id, 'students.read-own')));
create policy students_admin_insert on public.student_records for insert to authenticated
  with check (app_private.has_permission(institution_id, 'students.manage'));
create policy students_admin_update on public.student_records for update to authenticated
  using (app_private.has_permission(institution_id, 'students.manage'))
  with check (app_private.has_permission(institution_id, 'students.manage'));

-- These are global role/permission definitions, with no member or tenant identifiers.
create policy roles_verified_select on public.roles for select to authenticated using ((select app_private.verified_session()));
create policy permissions_verified_select on public.permissions for select to authenticated using ((select app_private.verified_session()));
create policy role_permissions_verified_select on public.role_permissions for select to authenticated using ((select app_private.verified_session()));
create policy membership_roles_select on public.membership_roles for select to authenticated
  using (app_private.active_member(institution_id, membership_id) or app_private.has_permission(institution_id, 'memberships.read'));
