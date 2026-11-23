# Controlled platform authentication rollout

## Readiness gates

| Gate | Required evidence |
| --- | --- |
| Migration order | **Passed locally.** Supabase CLI replays all seven migrations on clean PostgreSQL. Database lint includes `platform_api`. pgTAP verifies grants, verified MFA sessions, expired sessions, replay, audit and tenant RLS. |
| Auth and privileged session | **Passed locally.** Isolated GoTrue and PostgREST verify email/password, recovery and TOTP. AAL2 access requires a matching verified TOTP factor on the live Auth session, an eligible user and an active private grant. Ordinary, expired and revoked sessions must be denied. |
| Hosted API exposure | **Pending approval and verification.** Host PostgREST must expose only `platform_api`. No public, graphql_public or private application schema is exposed and unused Edge Functions remain unpublished. Verify Storage restrictions separately. |
| Initial account | **Pending explicit approval.** Use the privately designated email from the approved change record. Issue one private Auth invitation and stage its immutable Auth UUID with the operator procedure. |
| Vercel activation | **Pending explicit approval.** Feature disabled by default. Build only with an approved canonical origin and a browser publishable key for the designated project. |
| GitHub CI for 3G | **Required on the exact reviewed PR head.** Check both Frontend and Database jobs before approving merge. |
| Attachment processing | **Disabled.** Keep it disabled until scanning, signed requests, real Storage API authorization, retention and cleanup are verified. |

Release remains blocked by any unverified shared authentication, scope or privileged-authorization control. The production console is read-only and returns the aggregate oversight payload only. Existing demo and local-only paths are independent. The local PostgREST schema list deliberately includes legacy APIs to retain the regression suite.

## Migration inventory and approved rollout

1. `20261122070259_tenant_auth_foundation.sql` creates tenant and Auth relationships, RLS and platform grants.
2. `20261122080530_institution_onboarding.sql` and `20261122081424_verification_document_access.sql` add onboarding and protected verification metadata. The first rollout leaves their API and workers unreachable.
3. `20261122092322_core_complaints.sql` and `20261122140000_complaint_services.sql` introduce complaint history, notifications, SLA, and restrictive attachment storage defaults.
4. `20261123093000_reporting_governance.sql` adds aggregate governance, audit, grant history and worker health.
5. `20261123100000_platform_auth_boundary.sql` adds the narrow console schema, two operator-only bootstrap routines and a session-specific immutable audit event.

Use only project reference `wrmbubtkhjzhdbepcpdq` with the confirmed NOVA STACK organization. After approval, first read and compare hosted migration history, table namespaces, Auth and Storage configuration and platform grant count. Stop on drift, conflicting policies or existing grants. Confirm backup/PITR availability and test restoration into a separate project. Preserve a secure copy of the exact prior dashboard configuration. Temporarily disable the Data API before applying application migrations, then configure its exposed schema list to **only** `platform_api`; use a controlled maintenance window if the inventory shows existing dependencies. Use the pinned CLI against a disposable rehearsal, then a reviewed linked dry-run, and record its output before executing an approved hosted migration. A local replay cannot prove a clean hosted history.

Verify after migration using a privileged read-only connection:

```sql
select version from supabase_migrations.schema_migrations order by version;
select table_schema, table_name from information_schema.tables where table_schema='platform_api';
select has_schema_privilege('anon','platform_api','usage') as anon_access,
       has_function_privilege('authenticated','platform_api.open_console()','execute') as can_call_guarded_rpc,
       has_function_privilege('authenticated','app_private.finish_initial_platform_admin(uuid,text)','execute') as can_provision,
       has_function_privilege('service_role','app_private.prepare_initial_platform_admin(uuid)','execute') as api_can_prepare;
select count(*) as active_grants from app_private.platform_admins where revoked_at is null;
```

Expect no tables in `platform_api`, permissions false/true/false/false, and zero active grants before authorized bootstrap on a fresh project. Probe HTTPS with anonymous and ordinary accounts. `public`, `graphql_public` and `app_private` profiles must fail. An ordinary authenticated account must receive `denied` from the entry RPC and 403 from the console. Repeat with AAL1, AAL2, and a revoked or expired session as applicable. For rollback, disable the frontend flag, redeploy or revert to the prior known-good Vercel build, and disable the hosted Data API. Revoke affected Auth sessions through the operator procedure. Preserve audit evidence and prefer a forward migration or a rehearsed restore over destructive rollback SQL.

## Supabase dashboard and Vercel checklist

- Enable the email/password provider and email confirmation. Disable public signup, anonymous Auth and unused providers. Configure TOTP enrollment and verification. Require strong unique passwords, short access token lifetime and refresh-token rotation. Configure trusted SMTP, rate limits and email link expiration.
- Use one HTTPS canonical site, such as `https://smart-resolve-web.vercel.app` after confirming its ownership. Add exact allowlist entries `/platform-auth/recovery` and `/platform-auth/activate` at that origin. Avoid wildcard preview redirects. Password recovery uses the standard PKCE confirmation link and returns to the same tab that requested the link, which holds the verifier. Avoid link-tracking rewrites.
- For an approved private invite, use the Supabase Auth admin invitation and configure its invite email to send `{{ .SiteURL }}/platform-auth/activate?token_hash={{ .TokenHash }}`. Auth consumes the one-time token; the app removes the query from history before making requests. The email recipient sets the password and enrolls the TOTP factor in their own browser.
- After hosted boundary verification, approve a separate release PR changing `platformAuthReleaseApproved` in `src/app/routes.tsx`. Set Vercel Production `VITE_PLATFORM_AUTH=true` only for that release, with `VITE_PLATFORM_ORIGIN`, `VITE_PLATFORM_SUPABASE_URL=https://wrmbubtkhjzhdbepcpdq.supabase.co` and `VITE_PLATFORM_SUPABASE_PUBLISHABLE_KEY`. Use only an `sb_publishable_` key. Leave the feature unset for preview and ordinary builds. Never set a database password, service-role key, invite token or authenticator secret as a Vite variable.
- Open `/#/platform-reviewer` on the canonical domain. The session uses dedicated tab-scoped storage, refresh and sign-out. Confirm the public workspace routes still use Demo Mode. A merge can create a new Demo Mode deployment through Vercel. Keep the source-controlled release gate closed in this PR.

## Activation approvals in order

1. Approve merging this PR. Its production gate remains closed and a resulting Vercel build contains only Demo Mode.
2. Approve the hosted inventory, backup and migration change separately. Disable the Data API during migrations. After migrations, verify that the only exposed schema is `platform_api` before reopening the API. Public institution functionality and attachments remain disabled.
3. Approve the activation release separately. Configure exact Auth URLs, SMTP and TOTP. Set Vercel environment values for the canonical Production origin and merge a reviewed release change opening the gate. Verify the private page is reachable and that unprivileged sessions are denied before inviting anyone.
4. Approve the privately designated initial account separately. Send the invite, stage its UUID and have the recipient set a password and enroll TOTP privately. Verify the completed setup before the operator grants access.
5. Verify the first privileged session with AAL2. Confirm the overview, check that the console audit recorded the session, and sign out. Repeat an unauthorized and revoked-session check using approved test accounts.
6. Smoke test the canonical public landing, workspace selection and Demo Mode, together with the private login, its exact callback routes and the absence of institution and attachment APIs. Capture the deployment ID and compare to the recorded rollback target.

## Private first administrator

The change record must identify the exact approved email privately. A privileged operator creates or sends the invitation in Supabase Auth only after approval and records the resulting Auth user UUID. Stage that UUID with `app_private.prepare_initial_platform_admin(uuid)` before the recipient opens the invitation. The procedure is single-use and expires after 24 hours. Existing grant history or prior bootstrap prevents repeating it. The account owner verifies the email, privately chooses a unique password and enrolls and verifies TOTP. The owner must never send the operator their password, one-time codes, authenticator secret or recovery codes. The operator confirms the verified user and the verified TOTP factor using dashboard metadata and completes provisioning through `app_private.finish_initial_platform_admin(uuid, text)` with an approved reason. Only the operator can call these functions. They check the user UUID, email confirmation, password existence and verified factor and write the completed grant history atomically. Subsequent access checks require AAL2 on that session.

For a lost or expired setup, halt rollout and approve recovery separately. Revoke outstanding sessions and review logs before deciding whether to clear an expired pending row under operator control. After activation, use the separate private grant management procedure only with an eligible second administrator. Keep a tested recovery procedure for the final administrator and revoke access when a device compromise is suspected. Keep all real credentials and link contents out of change records, shell history and logs.

## Local verification

Run the regular `npm ci`, TypeScript, lint, test and production build commands. Apply all seven migrations to an empty local Supabase PostgreSQL with the pinned CLI, lint all three application schemas, then run pgTAP. The fallback used real local GoTrue, PostgREST and Mailpit, but lacks the Storage schema. The database test marks the Storage-policy assertion skipped in that environment.

For the isolated API test, start disposable GoTrue on loopback port 55435 with public signup disabled and Mailpit on loopback port 55424. Start PostgREST on loopback port 55436 with `platform_api` as the only exposed schema. Both must use an empty migrated `smartresolve_3g` database in the local `smartresolve-auth-test-db` container. Supply the synthetic local status JSON through `SMARTRESOLVE_LOCAL_STATUS_FILE`, refresh the isolated test keys immediately before the run, and execute `node supabase/verification/platform-auth.mjs` once per fresh database. It exercises private onboarding, password sign-in, MFA, PKCE recovery, refresh, schema denial, grant revocation and immutable session audit. Use only synthetic users.
