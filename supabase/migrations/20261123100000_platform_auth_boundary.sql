-- Hosted PostgREST must expose this schema exclusively during the first rollout.
create schema platform_api;
revoke all on schema platform_api from public,anon,authenticated,service_role;
grant usage on schema platform_api to authenticated;

create table app_private.initial_platform_setup (
  singleton boolean primary key default true check(singleton),
  target_user uuid not null references auth.users(id),
  expires_at timestamptz not null,
  prepared_at timestamptz not null default now(),
  prepared_by name not null default session_user,
  completed_by name,
  completed_at timestamptz
);
create table app_private.platform_console_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  session_id uuid not null,
  opened_at timestamptz not null default now(),
  unique(user_id,session_id)
);
alter table app_private.initial_platform_setup enable row level security;
alter table app_private.platform_console_audit enable row level security;
revoke all on app_private.initial_platform_setup,app_private.platform_console_audit from public,anon,authenticated,service_role;
create trigger platform_console_audit_immutable before update or delete on app_private.platform_console_audit
  for each row execute function app_private.complaint_history_immutable();

-- Provisioning is callable by the privileged SQL operator only and creates no Auth user.
create function app_private.prepare_initial_platform_admin(account uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(410761,72);
  if exists(select 1 from app_private.platform_admins) or exists(select 1 from app_private.initial_platform_setup) then
    raise exception 'Initial platform setup already exists; use the recovery procedure' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users u where u.id=account and (u.banned_until is null or u.banned_until<=now())) then
    raise exception 'Account unavailable' using errcode='22023';
  end if;
  insert into app_private.initial_platform_setup(target_user,expires_at) values(account,now()+interval '24 hours');
end; $$;

create function app_private.finish_initial_platform_admin(account uuid, change_reason text) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(410761,72);
  if change_reason is null or length(btrim(change_reason)) not between 1 and 1000
    or exists(select 1 from app_private.platform_admins) then
    raise exception 'Initial platform setup unavailable' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users u where u.id=account and u.email_confirmed_at is not null
    and nullif(u.encrypted_password,'') is not null and (u.banned_until is null or u.banned_until<=now())
    and exists(select 1 from auth.mfa_factors f where f.user_id=account and f.factor_type='totp' and f.status='verified')) then
    raise exception 'Verified email, password and TOTP are required' using errcode='22023';
  end if;
  update app_private.initial_platform_setup s set completed_at=now(),completed_by=session_user
    where s.target_user=account and s.completed_at is null and s.expires_at>now();
  if not found then raise exception 'Initial platform setup unavailable' using errcode='22023'; end if;
  insert into app_private.platform_admins(user_id) values(account);
  insert into app_private.platform_grant_history(operator_id,target_id,action,reason)
    values(account,account,'grant','Initial operator provisioning: '||left(btrim(change_reason),968));
end; $$;

create function app_private.platform_console_authorized() returns boolean
language sql stable security definer set search_path='' as $$
  select app_private.is_platform_admin() and exists (
    select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
    where s.id::text=auth.jwt()->>'session_id' and s.user_id=auth.uid() and s.aal='aal2'
      and f.factor_type='totp' and f.status='verified'
  );
$$;

create function app_private.platform_entry_state() returns text
language sql stable security definer set search_path='' as $$
  select case
    when not app_private.verified_session() then 'denied'
    when app_private.platform_console_authorized() then 'authorized'
    when exists(select 1 from app_private.platform_admins g where g.user_id=auth.uid() and g.revoked_at is null) then 'mfa_required'
    when exists(select 1 from app_private.initial_platform_setup s
      where s.target_user=auth.uid() and s.completed_at is null and s.expires_at>now()) then 'setup_pending'
    else 'denied'
  end;
$$;

create function app_private.open_platform_console() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  overview jsonb;
begin
  if not app_private.platform_console_authorized() then
    raise exception 'Platform administrator with MFA required' using errcode='42501';
  end if;
  overview:=app_private.platform_governance('overview','{}'::jsonb);
  insert into app_private.platform_console_audit(user_id,session_id)
    values(auth.uid(),(auth.jwt()->>'session_id')::uuid) on conflict(user_id,session_id) do nothing;
  return overview;
end; $$;

create function platform_api.entry_state() returns text
language sql security invoker set search_path='' begin atomic
  select app_private.platform_entry_state();
end;
create function platform_api.open_console() returns jsonb
language sql security invoker set search_path='' begin atomic
  select app_private.open_platform_console();
end;
revoke all on function app_private.prepare_initial_platform_admin(uuid),app_private.finish_initial_platform_admin(uuid,text),
  app_private.platform_console_authorized(),app_private.platform_entry_state(),app_private.open_platform_console(),platform_api.entry_state(),platform_api.open_console()
  from public,anon,authenticated,service_role;
grant execute on function app_private.platform_entry_state(),app_private.open_platform_console(),
  platform_api.entry_state(),platform_api.open_console() to authenticated;
