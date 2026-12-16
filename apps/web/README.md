This is the browser frontend for the Cable Design Tool backend.

## Getting Started

1. Copy environment template:

```bash
copy .env.example .env.local
```

2. From repository root, start backend + frontend together:

```bash
npm run dev:full
```

3. Open the frontend in your browser:

```text
http://localhost:3001
```

Notes:

- The frontend calls the backend via server-side requests using `API_BASE_URL`.
- Browser requests use same-origin `/v1/...`, proxied by a Next.js route handler to `API_BASE_URL`, so `cdt_session` stays on the frontend origin in local, Test, and Production.
- Normal flow uses `/login` and `/register`, then forwards the session cookie to backend APIs.
- Optional temporary legacy header mode can be enabled with:
  - `API_LEGACY_AUTH_HEADERS=true`
  - plus `API_ROLE` / `API_USER_ID`

Current browser routes:

- `/login` - sign in page for existing users
- `/register` - create account page
- `/` - health, project list, create project
- `/library` - catalog search/filter for components (family, active/inactive, stock status)
- `/library/[componentId]` - component detail and compatibility hints
- `/admin/datastores` - owner-focused unreviewed library review queue with filters and approve actions
- `/projects/[projectId]` - project members/policy, filterable/sortable harness list, and create harness
- `/harnesses/[harnessId]` - opens the harness canvas
- `/harnesses/[harnessId]/canvas` - graphical connector and path editing
- `/harnesses/[harnessId]/wirelist` - pin, wire, contact, signal, and label editing
- `/harnesses/[harnessId]/details/new` - harness summary, cable section totals, and bill of materials

## Standalone Frontend Commands

If you only want to run frontend commands:

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run test
npm run test:e2e
```

## Test Coverage Notes

- Vitest covers API client requests, error handling, and harness editing and calculation utilities.
- Playwright covers:
  - home/library rendering smoke
  - project and harness creation, canvas and wirelist authoring, and BOM review in Details
  - admin datastore moderation flow: filter queue -> bulk approve -> archive
