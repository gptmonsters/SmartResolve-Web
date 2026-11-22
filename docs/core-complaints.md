# Core complaint management

## Local workflow

Use the local setup in [institution-onboarding.md](institution-onboarding.md), including a verified Auth account and the loopback-only Vite configuration. Choose an authorized tenant in `/onboarding/workspace`, then open a Student, Officer, or Institution Admin complaint workspace. Administrative actions require a current AAL2 session. If an institution has no organizational unit, an authorized administrator can add the first reporting unit. Migration defaults supply five categories. The demo workflow stays in production bundles.

Students choose a category and unit, review title, body, priority and confidentiality, and receive a server-generated institution-scoped tracking reference. Student, Officer and Institution Admin routes support their respective queues and case details. Messages and notes are separate. Officers can work only on active assignments. Admins confirm effective priority independently of the submitted suggestion. There is no attachment upload or download, SLA automation, notification delivery, or complaint export.

## State transitions

| Before | Operation | After | Authorized actor |
| --- | --- | --- | --- |
| None | Submit | Submitted | Active student with an active linked student record |
| Submitted | Review | Under review | Tenant admin with AAL2 |
| Submitted, Under review, Assigned, In progress, Reopened | Assign or reassign | Assigned | Tenant admin with AAL2. Target must be an eligible officer in the same institution. Reassignment requires a reason. |
| Assigned | Start work | In progress | Current officer |
| In progress | Progress update | In progress | Current officer |
| In progress | Submit proposed resolution | Resolution submitted | Current officer |
| Resolution submitted | Return resolution | In progress | Independent tenant admin with AAL2 and a reason |
| Resolution submitted | Approve final closure | Closed | Independent tenant admin with AAL2 |
| Closed | Request reopening | Closed with a pending request | Student owner, inside the configured window |
| Closed, reopening pending | Reject reopening | Closed | Independent tenant admin with AAL2 and a reason |
| Closed, reopening pending | Approve reopening | Reopened, new cycle | Independent tenant admin with AAL2 and a reason |

Submitting a proposed resolution never closes a case. A reviewer cannot give final approval to their own proposal or while assigned as case officer. Confirming priority, authorized messages and notes, requests and decisions, and feedback are recorded as events. Tenant admins can configure a reopening window of 0 to 365 days, with 0 disabling requests and 14 as the default. Closure stores its timestamp. Approved reopening ends the old assignment and increments the cycle. Resolutions, reopening decisions, and one 1–5 rating per closed resolution cycle remain visible to permitted readers.

The submit transaction binds a request UUID and canonical payload digest to the current student membership. Retries with the same payload return the same case and reference. Other mutations lock the case row and require its current version, then write the case state and audit event in one transaction. A stale request must refresh. A partial index prevents multiple current assignments, proposed resolutions, or pending reopening requests. Composite foreign keys prevent relationships to other tenants.

## Confidentiality and access

All complaint tables, including the identity association and scoped reveal grants, are in `app_private`, use RLS, and have no client table grants. The public invoker RPC delegates to a closely scoped private definer function with a fixed search path and no dynamic data queries. It checks current Auth session, tenant status, membership, role permissions, and per-case ownership or assignment. Scope supplied by the caller only narrows authenticated read privileges.

Confidential submissions never include the student's structured name, admission number, user ID, or record association in ordinary case responses, messages, notes, or timeline entries. Staff on identified cases see the student's display name. Platform grants confer no case access. Revealing a confidential identity requires a current tenant administrator with AAL2, a specific complaint, a mandatory reason, and a separately provisioned row in `app_private.complaint_identity_grants`. A trusted operator can add or remove this grant for an approved tenant admin membership. There is no browser provisioning endpoint. The reveal transaction records the actor, case, tenant and reason before returning just the display name and admission number. The audit table rejects edits and deletes. Routine timelines omit both reveal events and raw actor identifiers.

A person can identify themselves or others in free text. The submit UI warns about this, and reviewers should avoid writing private identifiers into public-facing text. Code should never log complaint request/response bodies or revealed identity data. Structured confidentiality controls do not redact free text.

## Verification and release

Use synthetic fixtures only. Apply migrations to a fresh local database, then run `supabase db lint`, `supabase test db`, and the following local HTTP integration script and frontend checks:

```sh
node supabase/verification/complaint-lifecycle.mjs
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

The integration script reads standard local Supabase status. The existing isolated GoTrue, PostgREST and PostgreSQL fallback can provide its loopback status via `SMARTRESOLVE_LOCAL_STATUS_FILE`. Service credentials are used by the synthetic test harness only.

The full CLI-managed Supabase run remains a mandatory hosted backend release gate. Prompt 3E should add private, scanned attachments and an idempotent SLA and notification worker, consuming internal complaint events with minimal, role-scoped payloads.
