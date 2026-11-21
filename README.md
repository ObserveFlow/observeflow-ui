# observeflow-ui

The ObserveFlow dashboard: a separate React application that talks to
`observeflow-server` over REST. It covers the UI in the architecture blueprint:
authentication, onboarding, the overview dashboard, errors, logs, distributed
traces, metrics, alerts, and project, service, API key, member and
organization management.

## Run it

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:5173
```

By default the UI runs against an **in-browser demo backend** with sample data,
so no server is needed. Sign in with **admin@example.com / observeflow**, or use
the "Use the demo account" link on the sign-in page. That page can also reset
the demo data, or start an empty install to try first-admin setup and
onboarding. Emails that would be sent (verification, password reset,
invitations) appear in a "Demo mailbox" panel under the sign-in pages.

Demo data is generated deterministically per minute, so charts, errors, logs and
traces agree with each other and keep moving as time passes. What you create is
saved in the browser's `localStorage`.

## Point it at observeflow-server

```sh
cp .env.example .env
# set VITE_API_MODE=http
OBSERVEFLOW_SERVER=http://localhost:8080 npm run dev
```

With `VITE_API_BASE_URL` empty, the dev server proxies `/api` to
`OBSERVEFLOW_SERVER`. The server must implement [docs/api-contract.md](docs/api-contract.md);
today it only has the ingestion RPC, so `http` mode is ready for when those APIs
land. `VITE_INGEST_URL` sets the endpoint shown in SDK setup instructions.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | Type-check only |
| `npm test` | Unit tests (mock backend contract and trace tree) |

## Layout

```
src/
  app/            router, providers (query client, theme, auth, workspace), layouts
  components/     ui (buttons, dialogs, tables...), charts (ECharts), tables, filters, navigation
  features/       one folder per area: auth, onboarding, overview, errors, logs, traces,
                  metrics, alerts, services, projects, organizations, settings, telemetry
  services/api    HTTP client and API error type
  services/mock   in-browser backend: control-plane store, seeded telemetry, REST router
  types/api.ts    shapes of every API request and response
```

Each feature owns its pages, API calls and components. The URL is the source of
truth for context: `/o/:orgId/p/:projectId/...`, and filters and time ranges
live in the query string, so every view can be shared as a link.

## Stack

React 19, TypeScript, Vite, Tailwind CSS 4, Radix primitives in shadcn-style
components, TanStack Query, TanStack Table, React Router, and ECharts. Chart
colours come from a colour-blind-checked palette with separate light and dark
steps. Every chart has a "View as table" toggle.
