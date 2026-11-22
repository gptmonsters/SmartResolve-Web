-- Existing buckets with conflicting visibility or limits must be reviewed manually.
do $$
declare conflict boolean;
begin
  if to_regclass('storage.buckets') is not null then
    execute $check$select exists (
      select 1 from storage.buckets where id='institution-verification' and
      (public is distinct from false or file_size_limit is distinct from 5242880 or
       allowed_mime_types is distinct from array['application/pdf','image/jpeg','image/png','image/webp'])
    )$check$ into conflict;
    if conflict then raise exception 'Existing verification bucket configuration conflicts with the migration'; end if;
  end if;
end; $$;

create unique index student_onboarding_email on public.student_records(institution_id,intended_email)
  where intended_email is not null;
create index verification_documents_application on app_private.verification_documents(application_id,created_at);

create function app_private.review_verification_documents(application uuid, document uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; object_ref text;
begin
  if not app_private.is_platform_admin() then
    raise exception 'Platform reviewer and MFA required' using errcode='42501';
  end if;
  if document is null then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'mimeType',mime_type,'bytes',bytes,'status',status)
      order by created_at),'[]') into result
      from app_private.verification_documents where application_id=application;
    return result;
  end if;
  select object_key into object_ref from app_private.verification_documents
    where application_id=application and id=document and status='clean';
  if object_ref is null then raise exception 'Document unavailable' using errcode='42501'; end if;
  return jsonb_build_object('objectKey',object_ref);
end; $$;

create function public.review_verification_documents(application uuid, document uuid default null)
returns jsonb language sql security invoker set search_path=''
begin atomic
  select app_private.review_verification_documents(application,document);
end;
revoke all on function public.review_verification_documents(uuid,uuid),
  app_private.review_verification_documents(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.review_verification_documents(uuid,uuid),
  app_private.review_verification_documents(uuid,uuid) to authenticated;
