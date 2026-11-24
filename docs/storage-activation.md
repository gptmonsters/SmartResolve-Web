# Storage compatibility and deferred activation

The initial database migrations provision private complaint metadata only. The Phase 1A inventory for SmartResolve `wrmbubtkhjzhdbepcpdq` showed zero recorded application migrations and no buckets. Hosted `postgres` can insert into `storage.buckets`, but does not own `storage.objects` or inherit or assume its owner role. PostgreSQL requires the table owner to create policies.

## Migration history

`20261122140000_complaint_services.sql` keeps its original version and application SQL. The removed block inserted a complaint bucket and created an object policy. Its prior file SHA-256 was `37382a80299314e476abdd2b39b99eea631c78149de64d8996e782471e21a362`. The new version is intended for environments where the seven application migrations have not run. Already-applied environments keep their existing records, buckets and policies because migration runners skip applied versions. Record the original revision and inspect the existing bucket in those environments. Keep any existing bucket private and its deny policies intact. Any reconciliation or removal needs a separate forward change and review of existing objects. Fresh database tests assert that the initial sequence creates neither a complaint bucket nor its object policy.

## Storage activation gates

1. Obtain approval for Storage activation. Confirm the supported Supabase Dashboard Storage bucket and policy controls with the project operator in an isolated project. Use the supported Storage API or Dashboard to create a private bucket. Apply and verify policies using the supported Storage policy interface with an authorized operator. If that interface cannot provision the required policy, use Supabase Support or keep activation blocked. Do not modify ownership, managed role membership or RLS.
2. Start with a private bucket restricted to PDF, JPEG, PNG and WebP at 5 MiB. Deny browser access to quarantine and unverified objects. Keep upload, preview, download and signed URL issuance disabled while verifying policies. A signed URL is a bearer credential until it expires.
3. Rehearse path and tenant authorization, scanner success/failure/quarantine, signature and size validation, link expiry, reassignment and suspension revocation, retention and orphan cleanup with synthetic objects. Use the Storage API to reconcile or remove objects. Database metadata alone cannot establish that an object is safe.
4. Request approval before enabling endpoints. Expose only clean objects after current case authorization, using short-lived links. Disabling those endpoints and reverting application flags is the first response to an incident. Preserve private bucket controls and audit evidence.

The current application only returns a safe metadata projection to authorized case roles. It returns no object key and issues no upload ticket, preview, file contents or signed URL. Production Demo Mode and the platform Auth release gate remain unchanged.

## Actual hosted backup operator checklist

- Get approval to export the verified project. Confirm network reachability and use an existing authorized database connection over verified TLS, with a PostgreSQL 17 client and direct or session-pooler connection. Check access to the required schemas and data, including Auth and Storage metadata. Supply the connection through a private service file and secret store. Keep credentials out of shell history, command arguments and logs.
- Agree on a restricted off-project encrypted destination, approved recipient key fingerprint, separate recovery-key custody and a retention deadline spanning the rollback window. Review whether any object bytes need a separate export. Logical PostgreSQL backups contain Storage metadata and do not include object bytes.
- Stream the logical archive into encryption without a plaintext file. Record the project reference, timestamp, database version, dump options and migration baseline. Calculate SHA-256 over the encrypted archive and store the manifest separately in an integrity-protected location.
- Verify the checksum, then have the recovery custodian decrypt into an isolated PostgreSQL/Supabase restore using a compatible server and supported managed-schema restore instructions. Disable outbound production integrations. Verify the archive contents, migration history, expected row counts and permissions, then record recovery time and dispose of the temporary copy according to policy.
- Hosted backup and restore are pending. The connected tools do not provide a backup artifact or database connection credentials. A synthetic rehearsal is separate from this requirement. Do not start hosted migrations until the encrypted hosted archive and restore evidence are available.

References [Create buckets](https://supabase.com/docs/guides/storage/buckets/creating-buckets) · [Storage RLS](https://supabase.com/docs/guides/storage/security/access-control) · [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
