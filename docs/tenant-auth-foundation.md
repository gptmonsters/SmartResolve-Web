# SmartResolve tenant and authentication foundation

## Run locally

Use Docker and a Supabase CLI that supports PostgreSQL 17. Run from the repository root. The configuration uses a distinct local project ID and contains no hosted reference or credentials.

```sh
supabase db start
supabase db reset --local
supabase db lint --local --level error --fail-on error
supabase test db --local
supabase stop
```

`db reset --local` erases the local development database. Use a disposable local environment. For an Auth API test environment, use `supabase start` instead of `supabase db start`. The SQL suite creates synthetic Auth users and sessions and exercises requests as the PostgreSQL `authenticated` and `anon` roles using the claims shape set by Supabase. It rolls back fixture data. It covers database authorization and constraints. It does not exercise GoTrue email delivery, token signing, browser refresh, or real factor enrollment.

## Local Auth integration

Run the following against a fresh, disposable local stack. The script checks the API and Mailpit URLs are on loopback and seeds random synthetic institutions and accounts in this project's Docker database container. It uses the local Auth administrator to create fixtures and authenticates test users through the normal APIs. Local credentials, verification links, session tokens, and TOTP secrets are kept out of the report and terminal output.

```sh
supabase start
supabase db reset --local
supabase db lint --local --level error --fail-on error
supabase test db --local
node supabase/verification/local-auth.mjs
```

Set `SMARTRESOLVE_SUPABASE_CLI` to the local CLI executable if it is outside your path. The integration test reads a real invitation from Mailpit, follows the verification link, sets a password, signs in and rotates the refresh token. It enrolls local TOTP factors for the institution and platform administrators. PostgREST checks cover AAL1/AAL2, tenant isolation, private platform grants, and revocation while the same access token still authenticates. The script leaves only synthetic records in the local stack. Reset the disposable database to clear them.

## Prompt 3B.1 verification

Docker exhausted its available disk while unpacking image layers for the complete CLI-managed stack. The integration was run in a disposable local stack using PostgreSQL 17.12, Supabase GoTrue 2.186.0, PostgREST 14.4, and Mailpit. GoTrue initialized its Auth schema, and the foundation migration was applied to the fresh application database. The integration harness used the same HTTP and SQL assertions with the local ports and container name adjusted for that stack.

- Supabase CLI 2.76.8 database lint reported no schema errors in `public` or `app_private`.
- `supabase test db` passed all 49 pgTAP assertions against the disposable database.
- Real verification email delivery and confirmation, password sign-in, JWT refresh, TOTP enrollment, and AAL2 verification passed.
- Actual authenticated PostgREST sessions enforced tenant boundaries, AAL1/AAL2 permissions, private grant isolation, and authorized platform RPC access. Existing, still-valid tokens lost access after institution suspension, membership suspension, or grant revocation.
- TypeScript, ESLint, 70 interface tests, the demo-data suite, and the production build passed.

**Mandatory backend release requirement:** Complete the CLI-managed stack startup, fresh reset, lint, pgTAP, and real Auth integration on a sufficiently provisioned disposable Docker host before any hosted backend release. To close that gap, run the documented commands on a disposable Docker host with adequate image storage, preferably using an overlay storage driver. The test database and Auth users should be synthetic and isolated from hosted projects.

## Identity and access

1. **Authentication** establishes a Supabase Auth user ID. Use verified email and password for students, officers, and institution admins. Admission numbers are strings used during student activation. The Auth provider handles password storage and recovery.
2. **Membership** links one Auth user to zero or more institutions. Pending, suspended, revoked, and suspended-institution memberships yield no tenant access. Frontend workspace selection identifies a requested tenant. The database verifies the membership on each request.
3. **Authorization** uses tenant-scoped membership roles and current permissions. Admin directory access and writes require the verified session claim `aal2`. Platform access uses a separately provisioned grant in `app_private`, also with `aal2`. An active platform grant does not confer tenant membership or give access to student records.

The session predicate binds the signed session ID to the signed user ID, requires a confirmed email, and checks account bans and session expiration against Auth rows. Supabase verifies signatures at the HTTP boundary. Authorization ignores role metadata supplied in claims. Revoking a membership, role, platform grant, or Auth session is reflected when the next transaction reads the changed row. Outstanding statements retain their database snapshot.

Future activation and staff invitations must be tenant-bound, single-use, expiring, and tied to the intended verified identity. In Prompt 3C, implement activation and invitation transactions to create the profile, activate the membership, assign the intended role, and link the matching student record. This milestone keeps those writes server-provisioned. It does not expose activation or onboarding endpoints.

## Tables and access

| Table | Relationship and client access |
| --- | --- |
| `institutions` | Unique uppercase institution code. Active members can read their institution. Status changes use the platform RPC. |
| `institution_settings`, `institution_status_events` | One settings row per institution. Authorized administrators at `aal2` manage settings and read the status timeline. Actor IDs and reasons stay out of the tenant-facing grant. |
| `organization_units` | Tenant-scoped parent FK and flexible unit type. Members read active units. Authorized administrators manage the unit list and may add a child under a same-tenant parent. A trusted future operation can support reparenting with cycle checks. |
| `profiles` | Primary key is the Auth user ID. Verified users read and update their own display name. |
| `institution_memberships`, `membership_roles` | Unique institution/user pair and composite membership FK for roles. Members read their own links. Authorized administrators can read links within their institution. Role and membership changes require trusted provisioning. |
| `student_records` | Unique normalized admission number per institution and one record per linked membership. Composite FKs scope the membership and unit. Students read their own record. Authorized administrators can maintain the directory, with activation links reserved for trusted provisioning. |
| `roles`, `permissions`, `role_permissions` | Global definitions readable by a verified session. Privileged role definitions require MFA and are immutable through the client. |
| `app_private.platform_admins` | Separate active or revoked grant per Auth user. Schema stays outside exposed API schemas. The client cannot read, create, or revoke grants. |

Tables explicitly enable RLS. Direct client deletes are denied. Mutations use column grants so identity and tenant keys cannot be changed through a client's UPDATE. Internal membership checks use fixed-table definer helpers in a non-exposed schema to avoid recursive policies. The exposed `set_institution_status` RPC delegates to a private function that enforces the active platform grant and MFA. It locks the target institution, allows active-to-suspended and suspended-to-active transitions, and appends an audit event within the same transaction. Pending institution approval belongs to onboarding.

## Frontend and rollout

`src/types/auth.ts` defines framework-independent Auth, profile, institution, membership, role, permission and student-record contracts. These contracts express UI state. Authorization remains in the database and trusted server operations. Existing Demo Mode, routes, and provider remain in use.

This is a forward migration. RLS, explicit grants, and the local configuration are committed together. Before any hosted application, verify the target ref, approved verification-email and MFA settings, exposed schemas, Auth schema compatibility, and existing objects. Review the migration and capture a backup or recovery point. For a disposable local database use reset. Once data exists, prefer a forward corrective migration that revokes affected grants or disables the exposed operation while preserving data. Dropping these tables or the private schema would discard membership and audit data and requires a separately reviewed recovery plan.

Next milestone after approval is institution verification and invitation/activation design and implementation, with Auth API tests before a hosted rollout.
