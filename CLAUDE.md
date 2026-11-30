# Cluvex Funnel (Adoll)

Next.js 16 (App Router, Turbopack) + React + TypeScript. Backend is InsForge (Postgres, auth, storage, functions). Reseller platform: lead magnets, AI ads, client portals, courses, webinars, pipeline CRM.

> `AGENTS.md` warns that this Next.js has breaking changes. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code.

## Commands

- `npm run dev` — dev server on http://localhost:3000
- `npm run build` / `npm start` — production build / serve
- `npm test` — Vitest (`npx vitest run <path>` for one folder or file)
- `npx tsc --noEmit -p .` — type-check (run before finishing a change)
- `npm run e2e:parity` — Playwright parity screenshots
- `npm run lint` — ESLint

## Layout

- `src/app/(console)/` — signed-in console pages (lead-magnets, ai-ads, pipeline, …)
- `src/app/api/` — route handlers; `src/app/f/[slug]` — public funnel pages
- `src/components/` — UI by tool (`funnel/`, `builder/`, `ai-ads/`, `client-portals/`, …)
- `src/lib/` — server logic and stores by tool; `src/lib/sync/` — per-user / per-workspace documents synced to InsForge

## Conventions

- Server stores use `ambientDoc(...)` (per reseller workspace). Owner API routes are wrapped in `ownerRoute(...)`; public slug routes in `publicRoute(...)`. `src/lib/__tests__/route-coverage.test.ts` enforces this.
- Slugs and public names must be unique across workspaces (`src/lib/slugs/registry.ts`).
- Browser-only data (localStorage / remote keys) must not change the first client render: gate it behind a mounted flag to avoid hydration errors.
- Never hardcode or commit keys. App code reads `.env.local`; the CLI reads `.insforge/project.json`.
- InsForge: use the `insforge` skills before writing SDK code. Inserts take an array: `insert([{ ... }])`.
- Prefer small, typed changes; keep new UI on the existing CSS variables (`--accent`, `--bg-panel`, …) so themes and accents keep working.

## Before finishing

1. `npx tsc --noEmit -p .` passes.
2. Relevant Vitest files pass.
3. UI changes: open the page in the dev server and check it.
