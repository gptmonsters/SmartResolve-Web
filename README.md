# SmartResolve-Web

Local UI demonstration for school complaint and issue management. The public website and three public demo portal roles use fictional demo records. Start at the homepage and choose **Explore the demo**. Use **Demo Mode** in the workspace header to switch roles.

## Run locally

Requires the Node.js version in `.nvmrc` and npm 11.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build, run `npm run build` followed by `npm run preview`.

## Demo walkthrough

1. Enter the Student workspace, submit a complaint, and note its tracking ID.
2. Switch to Institution Admin, find the complaint, and assign Daniel Bello.
3. Switch to Officer, start work, and submit a resolution.
4. Switch to Institution Admin and approve closure. Return to Student to leave a rating or request reopening.
5. Register a sample institution from the public site. Use the confirmation reference to track the application.

The separate platform sign-in demonstration at `/#/platform-reviewer` previews credentials and MFA without authenticating. Platform pages are unavailable until server-side authorization and MFA are implemented.

Demo records and preferences use browser storage. Attachment previews use session memory. Restore fictional records through **Reset demo data** in the workspace user menu. Authentication, delivery, and other backend-dependent actions are simulated or labeled in the interface.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```
