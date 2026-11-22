# Institution verification and user onboarding

## Local use

Prompt 3C is local-only. The feature branch disables automatic Vercel deployments. Production and preview builds keep the existing Demo Mode and exclude the local Auth interface. Hosted project `wrmbubtkhjzhdbepcpdq` remains a future deployment target.

Use a disposable local stack and run the incremental migrations after the tenant foundation. Put only a local publishable key or local legacy anon key in `.env.local`:

```dotenv
VITE_LOCAL_ONBOARDING=true
VITE_LOCAL_SUPABASE_URL=http://127.0.0.1:54321
VITE_LOCAL_SUPABASE_PUBLISHABLE_KEY=
```

Open the Vite dev server on `http://localhost:5173`. The app accepts only loopback development origins and API endpoints on the explicitly supported local ports. It uses PKCE and a fixed same-origin `/auth/callback`. Local email confirmation and TOTP are enabled. Signup creates only the Auth identity. A separately provisioned private grant and AAL2 are required for the review queue at `/#/platform-reviewer`.

On the disposable database, provision the reviewer through trusted SQL using the verified Auth UUID. The user then signs in and completes TOTP. The public registration and tracking routes use the local service when explicitly enabled. Users can select active institutions in `/onboarding/workspace`. Institution Admin onboarding controls call the same MFA-protected RPCs used by the integration tests.

## Data and workflow

- Applications, review events, tracking secrets, verification-document metadata, invitations, audit events, import batches, rate windows, and the mail outbox live in `app_private`. They have RLS and no client table grants. Student email stays outside the authenticated column grants. Unit and student relationships use tenant-safe composite foreign keys.
- A verified representative submits an application. Database validation, rate windows, duplicate constraints, and a request ID protect the submission. The tracking secret is a keyed, non-guessable value. Only its digest is stored with the application. The public response contains status only.
- A platform reviewer can request information, approve, or reject with a recorded reason. The application row is locked during a decision. Approval creates the institution, settings, first administrator invitation, audit events, and outbox entry in one transaction. Roles and permissions are a fixed catalog defined by the migrations. Tenant roles become effective only when a valid invitation is accepted.
- Invitation tokens are random, expiring, single-use, and stored by hash. The outbox holds the delivery token encrypted until the worker acknowledges it. Review privileges cannot be supplied in the application or invitation acceptance. Acceptance binds to the current confirmed Auth email and, for students, to the matching roster admission number. Membership sessions use current database authorization.
- Student CSV template headers are `Name,Email,Admission Number,Unit ID`. Unit ID is optional. The client reads at most 100 KB and 100 rows and preserves leading zeros. The server validates every row, checks duplicates within the batch and institution, revalidates on commit, and records a stable summary by request ID. An invalid batch creates no student records. Staff invitations can assign Officer or Institution Admin only, within the administrator's authorized tenant. The service supports resend, revoke, and membership suspension.
- Outbox delivery leases jobs before sending, retries stale leases, uses a stable message ID, and clears encrypted payloads on acknowledgment or invalidation. SMTP delivery is at least once, so a crash after SMTP acceptance can result in a duplicate message. The invitation is still single-use. Configure the scheduler and operational handling for jobs that exhaust retries before release.

## Mail and verification documents

Expose Mailpit's local SMTP port `54325` (or `55425` in the isolated fallback). Run the development worker with `node supabase/verification/deliver-onboarding.mjs`. The Edge worker additionally requires a private scheduler secret, a local SMTP host, and a loopback or Docker-local API. Service keys belong only to these server-side processes. Run the mail worker regularly while testing.

Where Storage is present the migration creates the private `institution-verification` bucket with a 5 MiB limit and PDF, JPEG, PNG, and WebP MIME types. The file-signature validator only classifies files as rejected or quarantined. Real upload URLs and upload-session issuance are disabled until malware scanning and object reconciliation are implemented. No route marks unscanned documents clean. Metadata access requires reviewer AAL2. The proposed download Edge Function rechecks this permission and the clean state before requesting a 60-second signed URL. The maintenance function expires empty reservations. Actual object deletion, scanning, and Storage and Edge end-to-end tests are release gates.

## Verification and release gates

Run the 3B pgTAP suite, database lint, and the Auth, onboarding, and password-recovery scripts against local services using synthetic data. All scripts accept the local CLI status. In the isolated GoTrue/PostgREST/Mailpit fallback, a local status JSON file and the extra loopback ports are supported. Keep status files and service credentials outside the repository.

A **complete CLI-managed Supabase run** on an adequately provisioned Docker host is mandatory before any hosted backend release. This includes a fresh migration reset, database lint, pgTAP, Auth integration, Storage authorization and signed URLs, Edge worker execution, and restricted redirects. Resolve scanner and orphan-object cleanup requirements before enabling real document intake. Production demo release and backend release are separate.

Prompt 3D should begin the tenant-scoped complaint workflow after review. Start with complaint categories, submission, confidentiality, assignments, and valid state transitions. Keep complaint records out of onboarding code.

## Results from the isolated verification run

The fallback used PostgreSQL 17.12, GoTrue 2.186.0, PostgREST 14.4 and Mailpit from Prompt 3B.1. Database lint on the application schemas passed. The 61 pgTAP assertions include the 49 tenant-foundation assertions. Live API tests exercised registration, public tracking, review decisions, concurrent approval, invalid-request rate windows, Mailpit delivery, invitation acceptance and replay restrictions, CSV validation, real TOTP, tenant separation, and the metadata and quarantine checks. The recovery tests checked an allowlisted callback, rejection of an external redirect, and sign-in with the recovered password. Chromium exercised local sign-in, the registration wizard and status tracking on a 390 px viewport.

Run the outbox worker with Mailpit SMTP forwarding enabled. For the CLI-managed Edge branch, configure `ONBOARDING_WORKER_SECRET`, `ONBOARDING_SMTP_HOST`, and `ONBOARDING_SMTP_PORT` in the Edge environment. Configure `ONBOARDING_LOCAL_PUBLIC_API` for signed download URLs if Storage is available. Do not place these values in Vite configuration.
