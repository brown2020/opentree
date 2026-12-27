# OpenTree — Agent Instructions

Read this file before making any changes. `spec.md` is the authoritative product spec and roadmap.

## Project overview

OpenTree is a free, open-source (GNU AGPL v3) family tree web application that researches the family from public sources. Users authenticate, create one or more trees, add people and relationships, upload photos and documents, and visualize connected pedigree charts. Data lives in Firebase (Auth, Firestore, Storage). The app is deployed on Vercel.

Almost everything runs in the browser via the Firebase client SDK, protected by Firestore and Storage security rules. The only server code is: `src/proxy.ts` (cookie-based route redirects), `/api/session` (UI cookie), the research source proxies under `src/app/api/research/` (see `docs/RESEARCH.md`), and the **AI research assistant** routes under `src/app/api/ai/`, which use the Firebase Admin SDK for Firestore (server-only, `src/lib/server/`) and Vercel AI Gateway. See `docs/AI_ASSISTANT.md`. The **AI researcher** (`src/lib/researcher/`, `src/lib/server/researcher/`) also runs on the server, as a Vercel Queue worker. See `docs/AI_RESEARCHER.md`.

## Product purpose

Help people build, share, and preserve family history without subscriptions or data lock-in. Core value: working relationships, connected tree visualization, full data export (GEDCOM + media ZIP), and collaboration.

## Tech stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router) |
| UI | React 19, Tailwind CSS 4, custom UI components (not shadcn) |
| Language | TypeScript (strict) |
| Backend | Firebase client SDK — Auth, Firestore, Storage |
| State | Zustand (`authStore`, `treeStore`) + React local state |
| Forms | React Hook Form + Zod (`src/lib/utils/validation.ts`) |
| Tree viz | D3 submodules (`d3-selection`, `d3-zoom`, `d3-transition`) + custom BFS layout in `familyTreeLayout.ts` |
| Dates | date-fns; Firestore `Timestamp` converted via `timestampToDate()` |
| Uploads | react-dropzone via `FileUpload` component |
| Export | Client-side GEDCOM + JSZip full-tree export |
| Package manager | **npm** (use `package-lock.json`; never switch to yarn/pnpm) |

## Repository structure

```
src/
├── app/
│   ├── (auth)/          # Guest-only routes — GuestGuard
│   │   login, signup, forgot-password, verify-email, email-link
│   ├── (dashboard)/     # Protected routes — AuthGuard
│   │   page.tsx         # Dashboard (owned + shared trees, activity)
│   │   settings/        # Profile, password, theme
│   │   tree/[treeId]/   # Tree view (D3 viz, list view, search, settings)
│   │   person/[personId]/  # Tabbed detail + edit/photos/docs/timeline routes
│   ├── layout.tsx       # Root layout + AuthProvider
│   └── globals.css
├── components/
│   ├── auth/            # AuthGuard, GuestGuard, forms
│   ├── person/          # PersonForm, PhotoGallery, DocumentList, TimelineView
│   ├── tree/           # FamilyTree, charts, map, discoveries, modals, ActivityFeed
│   ├── research/       # Research panel, feed, review queue
│   ├── start/          # Sketch a family (first tree)
│   ├── providers/       # AuthProvider
│   └── ui/              # Button, Input, Modal, Sidebar, Header, etc.
└── lib/
    ├── firebase/        # config, auth, firestore, storage, members, relationships, activity
    ├── hooks/           # useAuth, useTree, usePerson, usePhotos, useDocuments, etc.
    ├── stores/          # authStore, treeStore
    ├── gedcom/          # GEDCOM lexer, dates, parser, living inference, import plan, export, synthetic generator
    ├── tree/            # familyIndex, chartLayouts, search, treeChecker, commitGedcomImport
    ├── research/       # Research engine, matching, journal, undo (browser)
    ├── geo/            # Offline place lookup for the maps
    ├── person/          # lifeEvents (person page timeline and sources)
    ├── types/           # Person, Tree, Relationship, Activity, media, events, genealogy
    └── utils/           # validation, gedcom (re-exports), exportZip, familyTreeLayout, relationshipCalculator
scripts/               # gedcom:inspect, gedcom:synthetic, emulator:seed (tsx)
firestore.rules          # Deploy with Firebase CLI
storage.rules
firebase.json
```

Path alias: `@/*` → `./src/*`

## Core architecture

```
Browser (Next.js client components)
  → Firebase Auth (session)
  → Firestore / Storage (direct reads/writes)
  → Security rules enforce access (owner / editor / viewer / public read)
```

**Data model highlights:**
- Trees: `trees/{treeId}` with `userId`, `isPublic`, `memberIds[]`, `rootPersonId`
- Relationships: tree-level subcollection `trees/{treeId}/relationships/` (not per-person); parent-child links carry `pedigree` (absent = birth)
- Sources: `trees/{treeId}/sources/` (GEDCOM SOUR records); citations live on people, facts, and families
- Person detail: public doc (name, gender, isLiving) + `restricted/profile` (vitals, date text, places, altNames, treeId) + `restricted/genealogy` (facts, names, notes, citations, media links, preserved vendor tags)
- Persons: `trees/{treeId}/persons/{personId}` with nested photos, documents, events
- Members: `trees/{treeId}/members/{userId}` with `editor` | `viewer` roles
- Activity: `trees/{treeId}/activity/` append-only log

**Canonical relationship resolution:** `buildAdjacencyMap()` in `src/lib/firebase/relationships.ts` — used by tree layout, person detail, GEDCOM export, relationship calculator.

**Storage paths:** `users/{ownerUserId}/trees/{treeId}/persons/{personId}/{photos|documents}/...` — files are always under the tree owner's UID even when editors upload.

## Key features (verified in code)

- Auth: email/password, Google OAuth, email link, email verification, password reset
- Family research: Grow my tree climbs the family through public sources; cited, resumable, undoable (`docs/RESEARCH.md`)
- First tree: sketch a family, pick a famous one, or import a GEDCOM (`src/components/start/`)
- Family map and Discoveries (Mayflower and Fortune lines, famous cousins)
- Dashboard: owned trees, shared trees, person counts, consolidated activity
- Tree view: D3 connected pedigree (ancestors up, descendants down, spouses side-by-side), list view toggle, re-root, search
- Person CRUD with biographical fields; tabbed detail (Overview, Photos, Documents, Timeline)
- Relationship CRUD (parent/child/spouse) with duplicate, cycle, and age warnings
- GEDCOM 5.5.1 import sized for Ancestry exports (3,000+ people) and full-fidelity export (`src/lib/gedcom/`)
- Pedigree / descendants / family / connected views, people search with surname and place indexes, Tree Checker (`src/lib/tree/`)
- Living-person privacy: no death record and born < 100 years ago ⇒ owner and editors only
- Inferred siblings and step-relationships (computed at display time, not stored)
- Relationship calculator (BFS path between two persons)
- Photo gallery, document upload, timeline events
- GEDCOM 5.5.1 export/import; full ZIP export (GEDCOM + media)
- Sharing: invite by email (viewer/editor); public/private toggle on tree
- Activity feed (tree page + dashboard summary)
- Settings: display name, profile photo, password change, theme (system/light/dark)
- Error boundaries on `(auth)` and `(dashboard)` route groups

## Important commands

```bash
npm run dev      # Dev server at localhost:3000
npm run build    # Production build (canonical typecheck + compile)
npm run lint     # ESLint
npm start        # Run production build locally
```

Firebase rules deploy (requires Firebase CLI login):
```bash
firebase deploy --only firestore:rules,storage
```

## Canonical validation

Run before committing:

```bash
npm run lint && npm run build && npm test
```

Unit tests run through Vitest with `npm test`. There is **no separate typecheck script** — `npm run build` runs TypeScript via Next.js.

## Non-interactive testing rules

- Never use watch mode (`--watch`, `-w`)
- Never open a headed browser or require manual login for CI-style checks
- Use `npm run lint`, `npm run build`, and `npm test` only
- Do not prompt for user input; pass non-interactive flags when available
- Firebase-dependent runtime behavior cannot be fully verified without `.env.local` credentials

## Development conventions

- **TypeScript first:** all source files `.ts` / `.tsx`
- **App Router:** route groups `(auth)` and `(dashboard)`
- **Client components:** mark `'use client'` when using hooks, state, or browser APIs
- **Styling:** Tailwind utility classes; emerald-600 primary; `dark:` variants for dark mode
- **Forms:** react-hook-form + `zodResolver`; infer form types from Zod schemas in `validation.ts` — do not duplicate interfaces
- **Dates:** store as Firestore `Timestamp`; use `toLocalDateString()` for date inputs
- **Uploads:** Storage first, then Firestore doc (prevents orphaned records)
- **Deletes:** cascade subcollections + storage + relationships (`deleteTree`, `deletePersonAndSubcollections`)
- **Batch writes:** chunk at 500 ops (`batchDeleteDocs`); use `writeBatch` for atomic multi-doc updates
- **Modals:** use `Modal` / `ConfirmModal` from `@/components/ui/Modal` with `size` prop
- **Suspense:** wrap pages using `useSearchParams()` in `<Suspense>`
- **Hooks:** one hook per data domain (`useTree`, `usePerson`, `usePhotos`, etc.)

## TypeScript and lint expectations

- `strict: true` in `tsconfig.json`
- ESLint via `eslint-config-next` (core-web-vitals + typescript)
- Fix lint errors in files you touch; do not drive large unrelated lint cleanups
- Prefer existing patterns over new abstractions

## Server / client boundary

Almost the entire app is client-side. Server code is limited to:
- `src/proxy.ts`: cookie-based route redirects
- `src/app/api/session`: sets the UI gate cookie
- `src/app/api/ai/assistant` and `src/app/api/ai/status`: the AI research assistant. These verify the Firebase ID token (`src/lib/server/verifyIdToken.ts`, using jose, not firebase-admin/auth, which crashes on Vercel), allow only tree owners and editors, load and redact tree data server-side, and enforce the monthly AI budget and rate limits in the admin-only `aiUsage` collection
- `src/app/api/ai/family`: reads photos, papers, and recordings a family adds, and restores photos (`docs/FAMILY_MATERIAL.md`). It stores nothing; the browser saves what the user approved
- `src/app/api/ai/researcher` and `src/app/api/queues/ai-research`: the AI researcher. The worker writes to trees with the Admin SDK, so it re-checks edit access before each save; models see no living people and no FamilySearch data; pages are only read through `src/lib/server/researcher/safeFetch.ts`
- `src/app/api/credits`, `src/app/api/credits/payment-intent`, `src/app/api/credits/confirm`, and `src/app/api/stripe/webhook`: AI credits and Stripe payments (BotMuseum's pattern; see `docs/PAYMENTS.md`). Credits are granted only from a verified Stripe PaymentIntent, idempotently by PaymentIntent ID, and only the server writes balances
- `src/app/api/research/`: read-only lookups in public genealogy sources, and FamilySearch sign-in. Signed-in users only, rate limited, fixed host list in `src/lib/server/research/http.ts`; never accept a URL from the caller
- **No** `'use server'` actions

Server-only modules live in `src/lib/server/` and must never be imported by client components. They hold the service account and bypass security rules. `src/lib/ai/` is pure, testable logic shared by the routes; client components may import its types only, plus `searchLinks`.

Server Components are used sparingly (e.g. auth page shells with metadata). Default to `'use client'` for anything touching Firebase, Zustand, or forms.

Do not add more API routes or Server Actions unless a feature needs server-side secrets, as the AI assistant does.

## Route protection

Protection uses **middleware** (session cookie) plus **client guards**:

| Layer | Location | Behavior |
|-------|----------|----------|
| `proxy.ts` | Server edge | Redirects based on `ot-auth` cookie (`1` = verified, `pending` = unverified) |
| `AuthGuard` | `(dashboard)/layout.tsx` | Redirect unauthenticated → `/login`; unverified → `/verify-email` |
| `GuestGuard` | `(auth)/layout.tsx` | Redirect authenticated → `/` |

`AuthProvider` syncs the `ot-auth` cookie when Firebase auth state changes. The cookie is a UX/defense-in-depth marker — not cryptographically verified. Firestore/Storage rules remain the authoritative data boundary. Full server-side token verification requires Firebase Admin SDK session cookies.

## State management

| Store / pattern | Purpose |
|-----------------|---------|
| `authStore` | Firebase user, `emailVerified`, `initialized`, `loading` |
| `treeStore` | Current tree session: persons, relationships, selection, root |
| Hook-local state | Fetch lifecycle, form state, modal open/close |
| React state in pages | View mode, sidebar, wizard visibility |

Prefer extending existing hooks/stores over adding new global state libraries.

## Testing expectations

No automated integration tests. Unit tests run via Vitest (`npm test`) for auth route matching and other pure logic.

## Files and systems requiring extra caution

| Area | Why |
|------|-----|
| `firestore.rules` / `storage.rules` | Production security; test rule changes mentally against owner/editor/viewer/public cases |
| `src/lib/firebase/firestore.ts` | Cascade delete, batch limits, tree ownership |
| `src/lib/firebase/members.ts` | Sharing invites, `memberIds` array sync |
| `src/lib/firebase/relationships.ts` | Graph integrity; `buildAdjacencyMap` is canonical |
| `src/lib/gedcom/` | Import/export correctness; run the 3,050-person synthetic tests after changes |
| `src/lib/research/`, `src/lib/server/research/` | Writes many people unattended; keep the living-person checks, ten-write steps with their journal entry, fill-only-empty rule, undo, and host allowlist intact |
| `src/lib/utils/familyTreeLayout.ts` | Layout algorithm; changes affect all tree rendering |
| `src/components/tree/FamilyTree.tsx` | Large D3 component; easy to break zoom/pan/selection |
| `firebase.json` | Contains project-specific bucket name |
| `.env.local` | Secrets; never commit (gitignored) |
| `src/lib/server/`, `src/app/api/ai/`, `src/app/api/credits/`, `src/app/api/stripe/` | Firebase Admin (bypasses rules), AI spend, and money; keep the auth, role, living-person redaction, budget, and idempotent credit-grant checks intact |

## Environment variables

All Firebase config is client-side (`NEXT_PUBLIC_*`):

```
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
```

Payments (see `docs/PAYMENTS.md`): `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`, `STRIPE_WEBHOOK_SECRET`, and optionally `NEXT_PUBLIC_STRIPE_PRODUCT_NAME`, `AI_FREE_CREDITS`, `AI_CREDITS_ASK`, `AI_CREDITS_RESEARCH`, and `AI_CREDITS_STORY`. Without the Stripe keys, purchases show "Payments are not configured".

Research (see `docs/RESEARCH.md`), server-only and optional: `FAMILYSEARCH_CLIENT_ID`, `FAMILYSEARCH_ENV`, `FAMILYSEARCH_REDIRECT_URI`. Without them FamilySearch shows "Not set up" and the other sources still work.

Server-only (AI assistant; set in Vercel, never `NEXT_PUBLIC_`): `AI_GATEWAY_API_KEY`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`, and optionally `FIREBASE_ADMIN_PROJECT_ID`, `AI_GATEWAY_MODEL`, `AI_MONTHLY_BUDGET_USD` (≤ 20), and `AI_ASSISTANT_DISABLED`. Without them the assistant shows a disabled state. Local-only: `AI_FAKE_MODEL=1` with the emulators.

Copy credentials into `.env.local` manually. There is no `.env.local.example` in the repo currently.

## Git workflow

| Branch | Role |
|--------|------|
| `main` | Stable production. **Never push directly**; `dev` is promoted to `main` only after Steve tests it |
| `dev` | The single working branch. All work is committed here; Vercel builds a preview for every push |

Autonomous agents:
- Work on `dev` only
- One focused, PR-sized change per run (even though commits go directly to `dev`)
- Pull `origin/dev` before starting and before pushing
- No feature branches and no PRs into `main`; do not merge or push to `main`
- Use conventional commit prefixes: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`

## Definition of done

A change is done when:
1. It matches the scoped task (one logical unit of work)
2. `npm run lint` passes
3. `npm run build` passes
4. Firestore/Storage rule changes are reflected in `firestore.rules` / `storage.rules` if data access changed
5. New UI follows existing Tailwind patterns and dark mode support
6. No secrets committed
7. Committed to `dev` and pushed to `origin/dev`

## Rules for autonomous runs

1. Read `AGENTS.md` and relevant sections of `spec.md` before coding
2. Inspect the code — do not trust docs alone
3. One focused change per run; do not bundle unrelated features
4. Reuse existing components, hooks, and utilities
5. Minimize diff scope; match surrounding code style
6. Do not refactor unrelated code
7. Do not switch package managers or add heavy dependencies without clear product need
8. Do not modify `.next/` or other generated output
9. Do not implement roadmap items unless they are the assigned task

## Stop conditions

Stop and report (do not guess) when:
- Working tree has uncommitted changes unrelated to your task
- `git pull` produces conflicts you cannot safely resolve
- Build fails due to missing Firebase env vars and the task requires runtime Firebase
- The task requires Firebase Admin SDK or server-side secrets (not available)
- Firestore rule changes need manual Firebase console verification you cannot perform
- Scope expands beyond a single PR-sized unit — document findings and stop

## Product planning

See `spec.md` for current state, known gaps, and the ordered product roadmap.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
