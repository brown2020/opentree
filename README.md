# OpenTree

A free, open-source family tree builder. Create trees, link relationships, visualize pedigrees with D3, attach photos and documents, collaborate with relatives, and export your data (GEDCOM + ZIP) without a subscription lock-in. Live demo: [opentree-brown.vercel.app](https://opentree-brown.vercel.app/).

## Features

Verified from the current codebase:

- Auth: email/password (with email verification), Google OAuth, email link (passwordless), password reset
- Onboarding wizard for the first tree; dashboard of owned and shared trees
- D3 family-tree visualization (custom layout, zoom/pan, re-root) plus list view and in-tree search
- Person CRUD with biographical fields, living flag, duplicate warnings
- Relationships (parent/child/spouse) with validation helpers; relationship calculator (BFS path / cousin degree)
- Person detail: overview, photos, documents, timeline events
- GEDCOM 5.5.1 import sized for Ancestry exports (facts, qualified dates, alternate names, step/adoptive links, notes, sources and citations, media links, vendor tags) with preview and progress; full-fidelity GEDCOM export and ZIP backup
- Pedigree, descendant, family-group, and connected views that stay fast at 3,000+ people; people search (name, Soundex, dates, places) with surname and place indexes
- Ancestry-style person page: facts and events timeline, family panel, notes, sources, media
- Tree Checker data-quality rules and a relationship calculator with common ancestors
- Sharing: invite by email (viewer/editor), pending invites; public tree route `/tree/[treeId]/public`
- Living-person privacy: no death record and born under 100 years ago means only the owner and editors see details
- Activity feed, user settings (profile, password, theme), dark mode (system/light/dark)
- Route protection via `src/proxy.ts` + non-secret session cookie (`POST /api/session`); Firestore/Storage rules are the data authority

## Tech stack

| Area | Choice | Version (package.json) |
| --- | --- | --- |
| Framework | Next.js (App Router) | ^16.4.5 |
| UI | React | ^19.3.1 |
| Language | TypeScript | ^6.0.3 |
| Styling | Tailwind CSS | ^4.3.4 |
| State | Zustand | ^5.0.16 |
| Forms | react-hook-form + Zod + `@hookform/resolvers` | ^7.91.0 / ^4.6.7 / ^7.0.2 |
| Visualization | d3-selection / d3-zoom / d3-transition | ^3.x |
| Backend | Firebase Auth, Firestore, Storage (client SDK) | ^13.2.0 |
| Export | jszip, custom GEDCOM helpers | — |
| Tests | Vitest | ^5.1.0 |

No Stripe or AI providers in this repo.

## Project structure

```
src/
  app/
    (auth)/          # login, signup, forgot-password, verify-email, email-link
    (dashboard)/     # home, settings, tree/[treeId], person/[personId]/…
    (public)/        # tree/[treeId]/public
    api/session/     # UI gate cookie (verified | pending | cleared)
  components/        # auth, person, tree, settings, ui, providers
  lib/
    firebase/        # config, auth, firestore, storage, members, activity, …
    gedcom/          # GEDCOM 5.5.1 lexer, dates, parser, import plan, export, synthetic generator
    tree/            # family index, chart layouts, search, Tree Checker, GEDCOM commit
    person/          # person-page life events and sources
    hooks/ stores/ types/ utils/ auth/
  proxy.ts           # Next.js proxy/middleware-style route gates
scripts/             # gedcom:inspect, gedcom:synthetic, emulator:seed (run with tsx)
firestore.rules
storage.rules
firebase.json
.firebaserc          # default project id for Firebase CLI
.github/workflows/ci.yml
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

Optional, server-only (AI research assistant; see [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md)): `AI_GATEWAY_API_KEY`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`, and optionally `AI_GATEWAY_MODEL` and `AI_MONTHLY_BUDGET_USD` (capped at 20). Without them, the assistant tab shows a disabled message and everything else works. Assistant requests use credits (1,000 free per account). To sell more, set `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`, and `STRIPE_WEBHOOK_SECRET` (see [docs/PAYMENTS.md](docs/PAYMENTS.md)).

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

## Testing and CI

- Vitest covers auth routes/session helpers, the GEDCOM parser/dates/import plan/export (including a 3,050-person synthetic Ancestry-style tree and a full round trip), chart layouts (including the fan chart), search, the Tree Checker and research hints, the relationship calculator and path finder, evidence grading, life stories, migrations, person privacy, duplicate detection, invite email helpers, and more under `src/**/*.test.ts`.
- CI: lint, typecheck, test, build on `dev`/`main` and PRs (Node 24), with Firebase `NEXT_PUBLIC_*` from Actions secrets.

## Deployment

Deploy as Next.js (demo: [opentree-brown.vercel.app](https://opentree-brown.vercel.app/). Configure the same public Firebase env vars on the host and keep Firestore/Storage rules in sync with this repo.

## Contributing

1. Branch from `dev`.
2. Treat Firestore/Storage rules as the authority boundary; the session cookie is a UI gate only.
3. Run lint, typecheck, and tests before opening a PR.
4. Never commit secrets or `.env*.local`.

## License

[GNU Affero General Public License v3.0](LICENSE.md) (AGPL-3.0).
