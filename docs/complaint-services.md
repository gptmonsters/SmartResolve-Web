# Complaint services

Prompt 3E runs against synthetic local data. Vercel deployment is disabled for the feature branch. Local complaint screens use the existing development-only loopback gate. The production bundle continues to use Demo Mode.

## Storage and attachments

The migration adds restricted attachment metadata, opaque UUID keys, expiry, retention, tenant-safe complaint references, and the reserved, quarantined, rejected, clean and pending-delete states. On a database with Supabase Storage it provisions a private 5 MiB bucket for PDF, JPEG, PNG and WebP and installs a restrictive deny policy for browser roles. If a bucket of the same name already exists with conflicting settings, migration fails. The shared file check compares extension, declared MIME type, size and header. Valid headers yield quarantine.

No RPC issues upload tickets or signed download URLs. The local UI explains the unavailable state and reminds recipients that confidential text and documents can contain identifying information. The metadata endpoint checks current complaint access and projects only ID, MIME type and byte size for clean records. It does not return filenames, actor IDs or object keys. The local worker expires unused reservations and marks expired records pending deletion. Actual object deletion, scanner integration, download issuance, live Storage ACL tests and malware quarantine verification remain mandatory before enabling uploads. Use server-side Storage APIs for object reconciliation and deletion. A signed URL is a bearer credential valid until expiry, so any future download flow needs short TTLs and current authorization at issuance. Avoid inline serving of untrusted content.

## SLA clocks

- Each tenant may publish immutable policy versions with a timezone, same-day working hours, working days, holiday dates, priority targets and category/priority overrides. Durations use business minutes. Times are stored in UTC.
- A new complaint uses its effective priority or the normal target until one is confirmed. A priority change recalculates against the pinned policy and original start of the cycle, preserving the earlier snapshot. Categories override the corresponding priority target.
- A new policy applies to future complaints and approved reopenings. Existing complaints keep their pinned version and historical deadlines. A complaint created without a policy remains without a deadline until a new cycle.
- Reassignment, proposed resolution and returned resolution leave the clock running. Closure stops processing. An approved reopening starts a new clock using the latest policy.
- Suspension skips processing and removes recipient visibility. Time still elapses. After reactivation the worker catches up on missing events for active complaints.
- Each deadline snapshot emits at most one warning, overdue event and escalation. The configured action recommends notifying an administrator or reviewing reassignment. Assignment remains a separately authorized workflow. Escalation records are server-written and the worker does not edit history.

## Notifications and local worker

Case notices are emitted in the same transaction as the status event. Onboarding emits application decisions, invitations and activations. Actionable invitation email continues to use the existing 3C outbox. The notice inbox rechecks current membership, institution state, role and assignment and requires AAL2 to read administrative complaint notices. Preference defaults are in-app on and email off. Notice bodies and emails exclude student identity, case descriptions and tracking tokens. Links lead into sessions where resource authorization runs again.

The delivery table acts as the durable outbox for complaint and onboarding notices. Jobs have recipient/event deduplication, a three-minute claim lease, exponential retries capped at one hour, and a terminal state after eight attempts. The worker rechecks email opt-in and audience authorization when claiming. SMTP is at least once if a process stops between sending and acknowledgement. The worker uses a stable Message-ID for that delivery. Keep worker credentials server-only.

Run the following in the development checkout against local Supabase and local Mailpit, with the same status file and SMTP port overrides as the onboarding worker. Schedule the one-shot command every minute via a local scheduler if continuous processing is needed. The command accepts only loopback endpoints and does not install a hosted schedule.

```sh
node supabase/verification/process-complaint-services.mjs
```

## Verification and release gate

Run the four pgTAP files, database lint, the local Auth/onboarding/password recovery scripts and `complaint-lifecycle.mjs`. The latter includes concurrent escalation, policy versioning, reauthorization, retention metadata and a Mailpit retry/deduplication test. Browser component tests exercise notice actions, SLA settings and the unavailable attachment state.

The full Supabase CLI stack remains a mandatory backend release requirement. In addition to Storage and scanning, validate scheduled worker operation, SMTP behavior under process crashes, and environment/credential controls before shipping a backend-enabled build. No migration has been applied to hosted Supabase.

Supabase references reviewed [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) and the [current changelog](https://supabase.com/changelog). The local checks used CLI v2.76.8 with an explicit loopback database URL. CLI v3 defaults to local operations and has different hosted-operation confirmation behavior.
