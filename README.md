# OpenTree

A free, open-source family tree builder. Create trees, link relationships, explore your ancestors in a full-screen fan chart, attach photos and documents, collaborate with relatives, and export your data (GEDCOM + ZIP) without subscriptions or lock-in. An optional AI research assistant, grounded in your tree's own evidence, runs on pay-as-you-go credits. Live demo: [opentreeai.vercel.app](https://opentreeai.vercel.app).

## Features

Verified from the current codebase (v0.3.0):

- Auth: email/password (with email verification), Google OAuth, email link (passwordless), password reset
- **Family research:** press Grow my tree and OpenTree climbs the family through Wikidata, Open Archives, Wikipedia, Wikimedia Commons, and the Internet Archive. It saves cited people, links, stories, and portraits as it goes, holds uncertain matches for review, resumes after a reload, and can be undone. FamilySearch support is built but needs an approved key. See [docs/RESEARCH.md](docs/RESEARCH.md)
- **Family map** of journeys by generation, and **Discoveries**: Mayflower and Fortune lines, famous cousins, notable ancestors
- Start by sketching a family, picking a famous one, or importing a GEDCOM; dashboard of owned and shared trees
- Full-screen ancestor fan view (the default when the home person has a known parent): pan/zoom that persists across views, people search, and a person drawer that opens Story, Family, Sources, and Notes plus photos and documents without leaving the chart. From the drawer you can re-center, set the home person, link relatives, or delete a person
- Pedigree, descendant, family-group, and connected D3 views (custom layout, zoom/pan, re-root), a list/People table, and in-tree search
- Person CRUD with biographical fields, living flag, duplicate warnings; Delete Person from the profile, edit page, chart popover, and People table (owners and editors)
- Relationships (parent/child/spouse) with validation helpers; relationship calculator (BFS path / cousin degree)
- Person detail: overview, photos, documents, timeline events; failed uploads (for example a Storage permission or network error) show a clear message
- GEDCOM 5.5.1 import sized for Ancestry exports (facts, qualified dates, alternate names, step/adoptive links, notes, sources and citations, media links, vendor tags) with preview and progress; full-fidelity GEDCOM export and ZIP backup
- Chart views stay fast at 3,000+ people; people search (name, Soundex, dates, places) with surname and place indexes
- Person page: portrait, life story, and a journey through their life with a map that follows along, world events for context, and how each family link is known
- Tree Checker data-quality rules and a relationship calculator with common ancestors
- **AI research assistant** (person page, owners and editors only): ask questions answered only from the person's and close family's facts, with `F#` citations and evidence grades; get next research steps plus free FamilySearch, Find a Grave, and Chronicling America search links; polish a life story without changing recorded dates or places. Living people are redacted server-side, answers are grounding-checked, and free use is capped at $20/month for the whole site. See [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md)
- **AI credits:** every account gets 1,000 free credits (ask 10, research steps 15, story 20). More can be bought as one-time Stripe credit packs, never a subscription: Starter $9.99 / 1,000, Top-Up $19.99 / 2,000, Researcher $49.99 / 5,000, Credit Pack $99.99 / 10,000. Bought credits work for every AI feature and beyond the site's monthly cap on free use. Failed requests are refunded. See [docs/PAYMENTS.md](docs/PAYMENTS.md). Everything else in OpenTree is free
- Sharing: invite by email (viewer/editor), pending invites; public tree route `/tree/[treeId]/public`
- Living-person privacy: no death record and born under 100 years ago means only the owner and editors see details
- Activity feed, user settings (profile, password, theme), dark mode (system/light/dark)
- Route protection via `src/proxy.ts` + non-secret session cookie (`POST /api/session`); Firestore/Storage rules are the data authority

## Tech stack

| Area | Choice | Version (package.json) |
| --- | --- | --- |
| Framework | Next.js (App Router) | ^16.5.0 |
| UI | React | ^19.3.1 |
| Language | TypeScript | ^6.0.3 |
| Styling | Tailwind CSS | ^4.3.5 |
| State | Zustand | ^5.1.0 |
| Forms | react-hook-form + Zod + `@hookform/resolvers` | ^7.92.0 / ^4.6.7 / ^7.0.10 |
| Visualization | d3-selection / d3-zoom / d3-transition | ^3.x |
| Backend | Firebase Auth, Firestore, Storage (client SDK) | ^13.4.0 |
| Server (AI + credits only) | firebase-admin (Firestore), jose (ID-token verification) | ^14.5.1 / ^6.2.19 |
| AI | Vercel AI SDK (`ai`) via Vercel AI Gateway | ^7.1.0 |
| Payments | Stripe (`stripe`, `@stripe/react-stripe-js`, `@stripe/stripe-js`): one-time PaymentIntents | ^23.2.0 / ^8.0.0 / ^10.5.0 |
| Export | jszip, custom GEDCOM helpers | — |
| Tests | Vitest, Playwright (e2e) | ^5.1.2 / ^1.65.2 |

Almost everything runs in the browser against Firebase. The only server code is the route gate (`src/proxy.ts`), `/api/session`, the AI assistant routes (`/api/ai/*`), the research source proxies (`/api/research/*`), and the credits/Stripe routes (`/api/credits/*`, `/api/stripe/webhook`). Server-only modules live in `src/lib/server/`.

## Project structure

```
src/
  app/
    (auth)/          # login, signup, forgot-password, verify-email, email-link
    (dashboard)/     # home, settings, credits (+ checkout, success), tree/[treeId], person/[personId]/…
    (public)/        # tree/[treeId]/public
    api/session/     # UI gate cookie (verified | pending | cleared)
    api/ai/          # assistant + status (server-side, Firebase ID token required)
    api/research/    # read-only proxies to public genealogy sources
    api/credits/     # balance, payment-intent, confirm
    api/stripe/      # signed webhook (payment_intent.succeeded)
  components/        # auth, credits, person, tree (incl. charts/ fan workspace + drawer), settings, ui, providers
  lib/
    research/        # research engine, matching, journal, undo
    geo/             # offline place lookup
    ai/              # assistant context, redaction, prompts, grounding, budget, handler (pure, testable)
    credits/         # packs, costs, payment verification, handlers
    server/          # server-only: ID-token verification, firebase-admin, usage + credit stores
    firebase/        # config, auth, firestore, storage, members, activity, …
    gedcom/          # GEDCOM 5.5.1 lexer, dates, parser, import plan, export, synthetic generator
    tree/            # family index, chart layouts (incl. fan), search, Tree Checker, GEDCOM commit
    person/          # person-page life events, sources, life story
    hooks/ stores/ types/ utils/ auth/ api/
  proxy.ts           # Next.js proxy/middleware-style route gates
scripts/             # gedcom:inspect, gedcom:synthetic, emulator:seed, e2e-seed (run with tsx)
tests/e2e/           # Playwright suite
tests/rules/         # Storage rules tests (Firebase emulators)
docs/                # AI_ASSISTANT.md, PAYMENTS.md, RESEARCH.md, ROADMAP.md
firestore.rules
storage.rules
firebase.json
.firebaserc          # default project id for Firebase CLI
.github/workflows/   # ci.yml (lint, typecheck, test, build), e2e.yml (rules tests + Playwright)
```

## Getting started

### Prerequisites

- Node.js 24 (matches CI)
- npm
- A Firebase project (Auth, Firestore, Storage)

### Clone and install

```bash
git clone https://github.com/brown2020/opentree.git
cd opentree
npm install
```

### Environment variables

| Name | Purpose | Where to get it |
| --- | --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase web API key | Firebase Console → Project settings → Your apps |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth domain | Same |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Project ID | Same |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage bucket | Same |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Messaging sender ID | Same |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | App ID | Same |

```bash
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
```

Optional, for FamilySearch research: `FAMILYSEARCH_CLIENT_ID`, plus `FAMILYSEARCH_ENV` and `FAMILYSEARCH_REDIRECT_URI` if needed ([how to get a key](docs/RESEARCH.md#connecting-familysearch)). Research with the other sources needs no keys.

Optional, for the AI research assistant and credits. Names without `NEXT_PUBLIC_` are server-only; set them on the host and never commit them:

| Name | Purpose |
| --- | --- |
| `AI_GATEWAY_API_KEY` | Vercel AI Gateway key. Without it the assistant shows a "turned off" message |
| `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | Service account for server-side Firestore (assistant data, usage counters, credit balances) |
| `FIREBASE_ADMIN_PROJECT_ID` | Optional; defaults to `NEXT_PUBLIC_FIREBASE_PROJECT_ID` |
| `AI_GATEWAY_MODEL` | Optional model override |
| `AI_MONTHLY_BUDGET_USD` | Optional in-app monthly cap on free use; defaults to 20, values above 20 are ignored |
| `AI_ASSISTANT_DISABLED` | Optional; `1` turns the assistant off |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`, `STRIPE_WEBHOOK_SECRET` | Credit-pack purchases. Without them the credits page shows "Payments are not configured" |
| `NEXT_PUBLIC_STRIPE_PRODUCT_NAME`, `AI_FREE_CREDITS`, `AI_CREDITS_ASK`, `AI_CREDITS_RESEARCH`, `AI_CREDITS_STORY` | Optional overrides |

Without any of these, the rest of OpenTree works normally. Full setup, the $20/month AI Gateway budget, and Stripe test-mode steps are in [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) and [docs/PAYMENTS.md](docs/PAYMENTS.md). For local AI testing with no keys or spend, use `AI_FAKE_MODEL=1` with the emulators.

Put values in `.env.local` only. `config.ts` initializes Firebase when `apiKey` is present. CI may also define `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`; it is not read by application config today.

### Firebase setup

1. Create a Web app and copy config into `.env.local`.
2. Enable Auth: Email/Password, Google, Email link as needed; configure authorized domains.
3. Deploy `firestore.rules`, `firestore.indexes.json`, and `storage.rules` (`firebase.json` / `.firebaserc`): `firebase deploy --only firestore:rules,firestore:indexes,storage`. Large-tree loading and GEDCOM import depend on the current rules and the `restricted.treeId` collection-group index.
4. Storage paths include profile photos and per-person tree media; rules enforce ownership/membership and file constraints.

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Run locally against the Firebase emulators (no credentials needed)

Requires Java 11+ for the Firestore emulator.

```bash
# Terminal 1: Auth + Firestore emulators with this repo's security rules
npx firebase-tools emulators:start --only auth,firestore --project demo-opentree

# Terminal 2: seed a 3,050-person synthetic tree (or pass your own .ged file)
npm run emulator:seed
npm run emulator:seed -- "Brown Family Tree.ged"

# Terminal 3: the app, pointed at the emulators
NEXT_PUBLIC_FIREBASE_API_KEY=demo-api-key \
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-opentree.firebaseapp.com \
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-opentree \
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-opentree.appspot.com \
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=0 \
NEXT_PUBLIC_FIREBASE_APP_ID=demo-app \
NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true \
npm run dev
```

Sign in as `owner@example.com` / `password123` (or `viewer@example.com` to see what a viewer sees). Emulator data is in memory and is lost when the emulators stop.

## Importing a GEDCOM (e.g. an Ancestry export)

1. **Export from Ancestry:** Trees → your tree → Tree Settings → *Export tree* → download the `.ged` file. Media files are not included in Ancestry's GEDCOM; OpenTree keeps their links and titles.
2. **Optional dry run on your computer** (nothing is uploaded):

   ```bash
   npm run gedcom:inspect -- "Brown Family Tree.ged"
   ```

   It prints people, families, facts, sources, citations, notes, media links, how many people will be treated as living, date-qualifier counts, vendor tags such as `_APID`, warnings, and the number of Firestore writes.
3. **Import in the app:** Dashboard → *New Tree* (an empty tree is best) → open the tree → *Import GEDCOM* (or the gear icon → *Import / Export* → *Choose GEDCOM File*). Review the preview, then click *Import N people*. Keep the tab open; a 3,000-person file takes well under a minute and shows progress. Imports add to a tree; they never replace or delete existing people.
4. After import the tree opens on the person with the deepest ancestry. Use the header search to jump to anyone, and *Tree checker* to review possible data problems.

What is imported: individuals; all names (alternate, married, AKA); sex; every fact and event with its original date text (`ABT`, `BEF`, `AFT`, `BET … AND`, `FROM … TO`, free-text phrases) and place; families with multiple spouses, marriage/divorce facts, and step/adoptive/foster links (`PEDI`, Ancestry `_FREL`/`_MREL`); notes (inline and `NOTE` records); sources, repositories, and citations (page, text, quality, Ancestry `_APID` record links); media references (`OBJE`, `_PHOTO`); Ancestry tags (`_MTTAG`). Other vendor tags are preserved and written back on export.

Living people: anyone with no death, burial, cremation, or probate record who was born less than 100 years ago (or whose birth cannot be shown to be older than that) is treated as living. Only the tree owner and editors see their details; viewers and public visitors see "Living *Surname*".

Export: gear icon → *Import / Export* → *Export to GEDCOM* writes GEDCOM 5.5.1 with all of the above; *Export as ZIP* adds uploaded photos and documents.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Next.js development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest |
| `npm run gedcom:inspect -- file.ged` | Dry-run a GEDCOM import locally and print a report |
| `npm run gedcom:synthetic -- --people 3050 --out file.ged` | Generate a synthetic Ancestry-style GEDCOM |
| `npm run emulator:seed [-- file.ged]` | Import a GEDCOM into the local Firebase emulators |
| `npm run test:rules` | Storage rules tests on the Firebase emulators (needs Java) |
| `npm run test:e2e:local` | Playwright suite against `next dev` and the emulators (needs Java) |
| `npm run test:e2e` | Playwright suite against an already-running app |

## Testing and CI

- Vitest covers auth routes/session helpers, the GEDCOM parser/dates/import plan/export (including a 3,050-person synthetic Ancestry-style tree and a full round trip), chart layouts (including the fan chart), search, the Tree Checker and research hints, the relationship calculator and path finder, evidence grading, life stories, person privacy, duplicate detection, person deletion, media upload error handling, the AI assistant (redaction, grounding, budget, rate limits, handler with a mock model), credits and Stripe payment verification, and more under `src/**/*.test.ts`. All fixtures are synthetic.
- CI (`ci.yml`): lint, typecheck, test, build on `dev`/`main` and PRs (Node 24), with Firebase `NEXT_PUBLIC_*` from Actions secrets.
- E2E (`e2e.yml`): Storage rules tests and Playwright on the emulators, plus a signed-in Playwright run against the Vercel preview.

## Deployment

Deployed on Vercel at [opentreeai.vercel.app](https://opentreeai.vercel.app). Configure the public Firebase env vars on the host (plus the optional AI and Stripe variables above), and keep `firestore.rules`, `firestore.indexes.json`, and `storage.rules` deployed in sync with this repo. Every push to `dev` builds a Vercel preview; `main` is production.

## Contributing

1. Work on `dev`, the single working branch. `main` is production and is updated only by promoting `dev` after it has been tested on the preview; don't push to `main` directly.
2. Keep each change focused, and use conventional commit prefixes (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`).
3. Treat Firestore/Storage rules as the authority boundary; the session cookie is a UI gate only. Server-only code (`src/lib/server/`) must never be imported by client components.
4. Run `npm run lint && npm run typecheck && npm test && npm run build` before pushing.
5. Never commit secrets, `.env*.local`, real GEDCOM files, or living-person data.

See [AGENTS.md](AGENTS.md) for full conventions and [spec.md](spec.md) for the product spec and roadmap.

## License

[GNU Affero General Public License v3.0](LICENSE.md) (AGPL-3.0).
