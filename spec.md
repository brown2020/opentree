# OpenTree — Product Specification

Authoritative product spec and roadmap for OpenTree. Supersedes prior planning documents including the old `spec.md` competitor-gap checklist.

For agent/development instructions, see [AGENTS.md](./AGENTS.md).

---

## 1. Product overview

### Product promise

OpenTree is a **free, open-source family tree app that researches your family with you**. Start from one person and it finds earlier generations in public sources, saves them with their evidence, and shows where the family came from. Anyone can create rich family histories, visualize relationships, collaborate with relatives, and **own their data** — full GEDCOM export plus a ZIP of all media, with no subscription or lock-in.

Licensed under **GNU AGPL v3**. Deployed on **Vercel** with **Firebase** as the backend.

### Target users

| Segment | Need |
|---------|------|
| Family historians | Build accurate trees, attach sources and media, export and preserve data |
| Casual genealogists | Quick onboarding, intuitive tree view, add parents/grandparents without training |
| Collaborating families | Share a tree with relatives; editors contribute, viewers browse |
| Privacy-conscious users | Control public vs private visibility; living people (no death record, born < 100 years ago) are anonymized for everyone but the owner and editors |
| Open-source advocates | Self-hostable stack, no vendor lock-in, inspectable code |

### Core workflows

1. **Sign up / sign in** → verify email → land on dashboard
2. **First tree** → sketch yourself, parents and grandparents (or pick a famous family, or import a GEDCOM) → research starts and the tree grows on screen
3. **Research** → press Grow my tree → review uncertain matches → keep going, or undo
4. **Build tree** → add people, link relationships, visualize connected pedigree, search/filter
5. **Enrich profiles** → photos, documents, timeline events, bio and vital facts
6. **Collaborate** → invite members by email (viewer/editor), toggle public visibility
7. **Export / import** → GEDCOM download, GEDCOM import into existing tree, full ZIP backup
8. **Discover connections** → relationship calculator, Mayflower and Fortune lines, famous cousins, notable ancestors

### Product goals

1. **Relationships are the product** — a working connected tree is non-negotiable
2. **Data freedom** — export everything, standard formats, no hostage data
3. **Modern UX** — fast, clean, mobile-responsive, dark mode
4. **Free and complete** — no paywalled features
5. **Trustworthy collaboration** — clear roles, activity visibility, privacy controls

---

## 2. Current application state

*Verified by code review, July 2026; updated December 2026. Items marked **(inferred)** are conclusions from code inspection, not user-tested claims.*

### What the app does today

OpenTree is a fully client-rendered Next.js app. Users authenticate via Firebase Auth; all reads/writes go directly from the browser to Firestore and Storage, enforced by security rules.

### Feature inventory

| Area | Status | Notes |
|------|--------|-------|
| Email/password auth | ✅ | Signup requires email verification |
| Google OAuth | ✅ | Popup-based |
| Email link (passwordless) | ✅ | Email stored in localStorage for return trip |
| Password reset | ✅ | |
| AI researcher | ✅ | An autonomous researcher for owners and editors: searches the web, reads pages, books, and scans, follows several branches at once, and has a second model challenge each find. Well-supported people, links, and facts are saved with the quoted source; probable and possible leads stay outside the tree until someone adds them. Runs on the server after the page closes, within a credit limit chosen per run (150 to 10,000). Pause, stop, and undo (see `docs/AI_RESEARCHER.md`) |
| Photos, letters and memories | ✅ | Drop in photos, papers, and typed or spoken memories: transcribed, translated, and matched to the tree, then reviewed before anything is saved. Originals are kept, photo restoration makes a separate copy, and undo takes it all back (see `docs/FAMILY_MATERIAL.md`) |
| Free family search | ✅ | One button climbs the tree in parallel through Wikidata, Open Archives, Wikipedia, Wikimedia Commons and the Internet Archive. Cited people, links, facts, biographies and portraits are saved as they are found; uncertain matches wait for review. Pause, resume after reload, undo. FamilySearch is built but needs an approved key (see `docs/RESEARCH.md`) |
| First tree | ✅ | Sketch a family on a chart, start from a famous family, or import a GEDCOM; research starts at once |
| Family map | ✅ | Birthplaces and journeys by generation on a zoomable map with a time slider; places are looked up offline |
| Discoveries | ✅ | Lines to Mayflower and Fortune passengers, notable ancestors, famous cousins, published family histories |
| Dashboard | ✅ | Owned + shared trees, person counts, activity summary |
| Create / delete trees | ✅ | Cascade delete of persons, relationships, members, activity, storage |
| Tree views | ✅ | Full-screen ancestor fan by default when the home person has a known parent; otherwise Connected. Pedigree, descendants and family group are also available. The fan remembers pan/zoom across views and opens Story, Family, Sources and Notes without leaving the chart. |
| Places & time | ✅ | Ancestral journey by generation, direct-line border crossings, migration routes, births by decade by country |
| People search & indexes | ✅ | Name (prefix + Soundex), birth/death ranges, any place, gender, living; surname and place indexes |
| In-tree search | ✅ | Header search jumps the current chart to a person |
| Research hub | ✅ | Tree-health score; direct-line research hints (missing parents, dates, places, death records) with record suggestions; Tree Checker date problems; side-by-side duplicate review; per-browser "not a problem" dismissals; never merges automatically |
| Person CRUD | ✅ | Full biographical fields + `isLiving` flag |
| Relationship CRUD | ✅ | Parent, child, spouse; tree-level storage |
| Relationship validation | ✅ | Duplicates, cycles, age warnings (warnings, not hard blocks) |
| Inferred siblings | ✅ | From shared parents |
| Inferred step-relationships | ✅ | Computed on person detail page |
| Relationship calculator | ✅ | Common ancestors; greats, cousins N× removed, half, step, in-law; path of people with plain-English steps; relationship to home person on person pages |
| Evidence grading | ✅ | Per-fact strong / moderate / weak / unsourced from source type, independence, and QUAY; family trees never count as evidence |
| AI research assistant | ✅ | Person page tab for owners and editors: questions answered from tree data with fact citations, next research steps plus free record-search links, and life-story polish. Living people are redacted server-side; flags invented years and names; free use within $20/month and per-user rate limits; disabled without `AI_GATEWAY_API_KEY` (see `docs/AI_ASSISTANT.md`) |
| AI credits | ✅ | 1,000 free credits; assistant requests cost 10/15/20; credit packs via Stripe (BotMuseum's tiers and flow: PaymentIntent + Elements, server confirmation, plus a webhook for payments, refunds, and disputes), granted idempotently; the $99.99 pack is offered where people start research or run low, and they go on where they were; bought credits work beyond the $20/month free allowance, up to what was paid; test payments never count in production; balances written only by the server (see `docs/PAYMENTS.md`) |
| Family book and narration | ✅ | Chapters by generation and everyone from A to Z, with sources; read aloud by the device or an AI voice; print or PDF; living people left out unless an editor includes them (see `docs/FAMILY_EXPERIENCE.md`) |
| Interviews and questions | ✅ | Questions for one relative worked out from gaps in the tree; copy, print, or record and transcribe; answers are reviewed before saving; nothing is sent |
| Children's storybooks | ✅ | Illustrated AI stories around a deceased ancestor's facts, always labeled, with a checked "What is true?" page |
| Life story | ✅ | Narrative generated only from tree facts, footnoted to the person's sources; lists gaps instead of guessing |
| Person detail tabs | ✅ | Overview (portrait, biography and life story, a journey of facts with a map that follows along and world events for context, family panel with how each link is known, notes, sources, media links), Photos, Documents, Timeline |
| Photo gallery | ✅ | Upload, lightbox, set profile photo, delete |
| Document management | ✅ | Typed uploads (PDF/images), view, delete |
| Timeline events | ✅ | Birth, death, marriage, etc. |
| GEDCOM export | ✅ | Client-side 5.5.1 with facts, names, notes, sources/citations, media links, step/adoptive links, preserved vendor tags |
| GEDCOM import | ✅ | Ancestry-scale (tested at 3,050 people): qualified dates, alternate names, multiple spouses, step/adoptive links, notes, sources/citations (`_APID`), media links, vendor tags; preview, batched writes with progress |
| Full ZIP export | ✅ | GEDCOM + all photos/documents per person |
| Member sharing | ✅ | Invite by email; pending invites for users without accounts |
| Public/private toggle | ✅ | Toggle + guest route at `/tree/[treeId]/public` |
| Living-person privacy | ✅ | No death record + born < 100 years ago ⇒ anonymized ("Living Surname") for viewers and guests; enforced in rules for profiles, genealogy, and media |
| Activity feed | ✅ | All CRUD paths log via hooks; per-tree and dashboard feeds |
| User settings | ✅ | Display name, photo, password, theme |
| Dark mode | ✅ | system/light/dark via localStorage |
| Error boundaries | ✅ | Auth and dashboard route groups |

### Current user flows

```
/auth routes (GuestGuard)
  login | signup | forgot-password | verify-email | email-link

/dashboard routes (AuthGuard — requires auth + verified email)
  /                     Dashboard
  /settings             Profile & theme
  /tree/[treeId]        Tree visualization + settings modal
  /person/[personId]    Tabbed person detail (+ /edit, /photos, /documents, /timeline)
```

### Integrations

| Service | Usage |
|---------|-------|
| Firebase Auth | All authentication |
| Cloud Firestore | Trees, persons, relationships, members, activity, users |
| Firebase Storage | Profile photos, person photos, documents |
| Vercel | Hosting/deployment **(inferred from docs and Next.js setup)** |
| Google OAuth | Social login via Firebase |

| Wikidata, Wikipedia, Wikimedia Commons, Open Archives, Internet Archive | Read-only family research, through `/api/research/*` |
| FamilySearch | Read-only, off until an approved key is configured |

No third-party analytics, or email delivery beyond Firebase Auth emails.

### Architecture summary

- **Frontend:** Next.js 16 App Router, React 19, TypeScript 6 (strict), Tailwind CSS 4. TypeScript 7 is not adopted: 7.0 ships no compiler API, and `typescript-eslint` (via `eslint-config-next`) rejects it.
- **State:** Zustand (`authStore`, `treeStore`) + per-hook fetch state
- **Data access:** Firebase client SDK modules in `src/lib/firebase/`
- **Validation:** Zod schemas in `src/lib/utils/validation.ts`
- **Visualization:** D3 selection/zoom/transition + custom layout (not d3-hierarchy)
- **Security:** `firestore.rules` and `storage.rules` — no server-side enforcement layer
- **No Server Actions or cron**. The one background job is the AI researcher's queue worker (`/api/queues/ai-research`, reachable only by Vercel Queues). `src/proxy.ts` is limited to cookie-based route redirects. The API routes are `/api/session` (UI cookie), `/api/research/*` (read-only proxies to public genealogy sources: signed-in users only, fixed host list, rate limited), the credits and Stripe routes, and `/api/ai/*` (the AI assistant: firebase-admin token verification, server-side data loading with living-person redaction, Vercel AI Gateway, and the monthly allowance for free use in the admin-only `aiUsage` collection)

### Data model

```
users/{userId}
trees/{treeId}
  ├── relationships/{id}     type: parent-child (pedigree) | spouse (marriage/divorce text, place, family facts)
  ├── sources/{id}           GEDCOM SOUR records (title, author, repository, _APID)
  ├── members/{userId}       role: editor | viewer
  ├── activity/{id}          append-only audit log; `type: 'research'` and `'ai-research'` entries are the research journals
  └── persons/{personId}       name, gender, isLiving (public fields)
        ├── restricted/profile    dates, places, bio, date text, places[], altNames[], treeId
        ├── restricted/genealogy  facts, names, notes, citations, media links, tags, preserved tags
        ├── photos/{id}
        ├── documents/{id}
        └── events/{id}
```

Relationships are stored at the **tree level** (one query loads all). `buildAdjacencyMap()` resolves the graph for display and export.

Storage files live under `users/{ownerId}/trees/{treeId}/persons/...` regardless of which member uploaded them.

### Technical constraints

1. **Client-first architecture** — business logic runs in the browser. The AI assistant routes are the only server code that holds secrets (the AI Gateway key and the Firebase service account)
2. **Firestore batch limit** — 500 operations per batch (handled in `batchDeleteDocs`)
3. **Few real-time listeners** — data is fetched on mount and after mutations; only the AI researcher's journal uses `onSnapshot`
4. **Auth guards are client-side** — dashboard routes flash loader then redirect; not server-enforced
5. **Public tree guest access** — unauthenticated reads allowed for public trees (persons, relationships); members/activity remain private
6. **Storage public reads** — public tree media readable without auth; living-person photos still redacted in UI
7. **No automated integration tests** — unit coverage exists for auth route matching, GEDCOM import/export helpers, privacy redaction, duplicate detection, and invite email utilities via Vitest
8. **No `.env.local.example`** — new developers must create `.env.local` manually from Firebase console

### Known limitations

| Limitation | Impact |
|------------|--------|
| No living-person redaction on public trees | ~~Living people's full details visible~~ **Fixed in Milestone 1** — client-side redaction; Firestore still returns full records |
| No pending invite system | ~~Cannot invite unsigned users~~ **Fixed in Milestone 3** — pending invites resolve on signup + verification |
| No GEDCOM import preview | ~~Import merges immediately~~ **Fixed in Milestone 2** — preview modal before commit |
| No guest/public viewing route | ~~Requires login~~ **Fixed in Milestone 4** — `/tree/[treeId]/public` read-only route |
| Activity logging incomplete | ~~Not all CRUD paths~~ **Fixed in Milestone 5** — centralized hook-based logging |
| No duplicate-person detection | ✅ | Name + birth year similarity warning on add person and GEDCOM import preview |
| No person merge | Fixing duplicates requires manual cleanup |
| Sources are import/export only | Imported sources and citations display on person pages; there is no UI yet to add or edit sources by hand |
| Living-person names on public trees | Anonymized in the UI and exports, but the public person document (name, gender, isLiving) is still readable via the Firestore API |
| GEDCOM media files | Links are kept; files are not downloaded from Ancestry (Ancestry's GEDCOM does not include them) |
| Very large trees | Tested at 3,000+ people; each full tree load reads every person and profile (~2 reads per person) |
| No printable chart export | ✅ | SVG pedigree export from tree view; Letter-sized, privacy-aware |
| Step-relationships not stored | Recomputed each render; cannot edit or override |

### Abandoned or partial systems

- **Old flat-grid tree view** — replaced by connected D3 pedigree (confirmed removed)
- **Per-person relationship subcollections** — migrated to tree-level relationships **(inferred from architecture)**
- **competitor-analysis.md** — retained as market research archive; not a living roadmap (see pointer at top of that file)

---

## 3. Product roadmap

Ordered by product impact and dependency. Each item is sized for one focused commit sequence on `dev`.

---

### Milestone 1: Living person privacy in public trees ✅ DONE

**User value:** Families can safely share trees publicly without exposing living relatives' birth dates, places, photos, or bios.

**Acceptance criteria:**
- When a tree is public, persons with `isLiving: true` show name + "Living" only in tree view, list view, search results, and person detail
- Living persons' photos, documents, timeline, and bio are hidden from non-owner/non-editor viewers
- Tree owner and editors see full data regardless
- Private trees unchanged

**Implementation note (May 2026):** Added `personPrivacy.ts` + `useTreePrivacy` hook. Redaction applied in FamilyTree, PersonCard, TreeSearch, person detail page, relation links, and GEDCOM export. Client-side only — raw Firestore data remains accessible to determined clients; server-side field filtering deferred.

---

### Milestone 2: GEDCOM import preview ✅ DONE

**User value:** Users can review what an import will add before modifying their tree.

**Acceptance criteria:**
- Selecting a `.ged` file shows a summary modal: person count, family count, sample names
- User confirms or cancels; no Firestore writes until confirm
- Clear warning when importing into a non-empty tree (merge, not replace)
- Errors (malformed file) shown before any writes

**Implementation note (May 2026):** Added `gedcomImport.ts` with `parseGedcomForImport()` validation, `GedcomImportPreviewModal`, and split parse/commit flow in `TreeSettingsModal` + `handleCommitGedcomImport` on the tree page. Parse errors show in settings; commit errors show in the preview modal.

---

### Milestone 3: Pending collaboration invites ✅ DONE

**User value:** Tree owners can invite relatives who have not signed up yet; access granted automatically on signup.

**Acceptance criteria:**
- Inviting unknown email creates a pending invite (not an error)
- On signup + email verification, pending invites resolve to `members/` docs and `memberIds`
- Owner sees pending vs accepted status in tree settings
- Owner can revoke pending invites

**Implementation note (May 2026):** Added `trees/{treeId}/invites/{email}` subcollection, updated `addTreeMember()` to create pending invites, `resolvePendingInvitesForUser()` via collection group query on email verification (`AuthProvider` + verify-email page). Owner UI shows pending vs active members; revoke supported. Firestore rules + collection group index added. User emails normalized to lowercase on signup for reliable matching.

---

### Milestone 4: Public read-only tree viewing ✅ DONE

**User value:** Anyone with a link can view a public tree without creating an account.

**Acceptance criteria:**
- `/tree/[treeId]/public` or similar route accessible without AuthGuard
- Unauthenticated read of public tree data per updated Firestore rules
- Living person redaction (Milestone 1) applies
- No edit affordances for guests
- Clear CTA to sign up for editing

**Implementation note (May 2026):** Added `(public)` route group at `/tree/[treeId]/public` with guest layout and read-only tree/list views. Updated Firestore rules for unauthenticated read of public trees (persons, relationships — not members/activity/invites) and Storage rules for public media. `FamilyTree`/`PersonCard` `readOnly` mode; public link copy in tree settings.

---

### Milestone 5: Complete activity logging ✅ DONE

**User value:** Collaborators see a trustworthy history of all tree changes.

**Acceptance criteria:**
- Activity entries for: person edit, photo add/delete, document add/delete, event add/delete, relationship delete, GEDCOM import, member add/remove
- Dashboard consolidated feed includes all entry types
- Logged user display name and timestamp on each entry

**Implementation note (May 2026):** Centralized `logTreeActivity()` in data hooks (`usePerson`, `usePhotos`, `useDocuments`, `useTimeline`, `useRelationships`, `useMembers`). Added delete/import activity types, shared `activityIcons`, and `activityStore` bump to refresh feeds after mutations. GEDCOM import logged from tree page; person edit uses `usePersons.update()`.

---

### Milestone 6: Duplicate person detection ✅

**User value:** Users avoid cluttered trees from accidental double-entry or messy GEDCOM imports.

**Acceptance criteria:**
- When adding a person or confirming GEDCOM import, warn if similar name + overlapping birth year exists
- Warning is dismissible; not a hard block
- "View possible duplicate" link to existing person

**Implementation note (May 2026):** Added `findSimilarPersons()` and `findGedcomImportDuplicates()` in `duplicatePerson.ts`. `PersonForm` shows dismissible `DuplicatePersonWarning` before create; GEDCOM preview lists possible duplicates with view links. Exact normalized name match; birth years must match when both known.

---

### Milestone 7: Printable pedigree export ✅

**User value:** Users can print or share a beautiful chart — a tangible output competitors charge for.

**Acceptance criteria:**
- "Export chart" action on tree view produces PDF or SVG of current rooted pedigree
- Output includes names and lifespan; respects living person redaction
- Readable at A4/Letter print size

**Implementation note (May 2026):** Added `pedigreeChartExport.ts` to render standalone SVG from `layoutFamilyTree` coordinates. Tree view "Export chart" downloads a Letter-sized SVG using privacy-redacted display persons. Users can print the SVG to PDF from any viewer; `printPedigreeChart()` helper included for future use.

---

### Milestone 8: Real-time collaborative updates

**User value:** Multiple editors see each other's changes without manual refresh.

**Acceptance criteria:**
- When another editor adds/edits a person in the same tree, local view updates within seconds
- No duplicate fetch storms; unsubscribe on unmount

**Implementation intent:** Replace one-shot `getDocs` in `usePerson` / tree page with Firestore `onSnapshot` listeners scoped to active tree.

---

### Milestone 9: Person merge

**User value:** Users can fix duplicate entries without manual relationship rewiring.

**Acceptance criteria:**
- Select two persons → merge into one survivor
- Relationships, photos, documents, events combined; duplicate relationships deduplicated
- Merge is irreversible with confirmation modal

**Implementation intent:** Transaction or batched writes: re-point relationships, move subcollections, delete merged person.

---

### Milestone 10: Source citations ⚠️ PARTIAL

**Implementation note (Nov 2026):** Sources (`trees/{treeId}/sources`) and citations on people, facts, and families are imported from GEDCOM, shown on the person page (with Ancestry record links), and exported. Manual add/edit UI is still to do.

**User value:** Serious genealogists can attach evidence to facts, building trust in the tree.

**Acceptance criteria:**
- Add source to a person (title, url or file, date, notes)
- Sources listed on person Overview tab
- Included in GEDCOM export (`SOUR` records)

**Implementation intent:** New `sources` subcollection under person; lightweight form; extend `gedcom.ts` export.

---

### Milestone 11: Ancestry-scale import and Ancestry-like views ✅ DONE

**Implementation note (Nov 2026):** `src/lib/gedcom/` (lexer, dates, parser, living inference, import plan, export, synthetic generator), batched commit with progress, person genealogy docs, tree-level sources, pedigree/descendant/family views, people search with surname/place indexes, Ancestry-style person page, Tree Checker, improved relationship calculator, 100-year living rule. CLI: `gedcom:inspect`, `gedcom:synthetic`, `emulator:seed`.

**Follow-ups:** manual source/citation editing; editing imported facts in the UI (today only birth/death/bio are editable; other facts are read-only); downloading or uploading media referenced by GEDCOM links; resumable imports; server-side redaction of living-person names on public trees.

---

### Milestone 12: Automatic family research ✅ DONE

**User value:** Enter one ancestor and watch generations appear, each with its evidence.

**Acceptance criteria:**
- One button researches several generations in parallel, with live progress, pause, and undo
- Progress survives a reload; repeated runs add no duplicates and never overwrite the user's entries
- Every person, fact, and link has a source and a reason; doubtful ones wait for review
- Possibly living people are never looked up or added

**Implementation note (Dec 2026):** `src/lib/research/` (engine, matching, plausibility, journal, undo), `src/lib/server/research/` (source adapters), `src/components/{research,start}/`, `src/components/tree/{map,discoveries}/`. Works with the already deployed rules. See `docs/RESEARCH.md`.

**Follow-ups:** FamilySearch approval and live check; more national archives.

---

### Milestone 13: Autonomous AI researcher ✅ DONE

**User value:** Give it a few names and it does the research a patient relative would do, in many languages, and shows its evidence.

**Acceptance criteria:**
- Works without FamilySearch, and gives no FamilySearch data or living people to a model
- Researches several branches at once, follows new leads, and tries other spellings and approaches when a branch stalls
- Every saved find quotes a source that code has confirmed contains the quote, and has passed an independent second model
- Probable and possible leads are never mixed into the tree
- Continues after the page is closed; repeated or interrupted work adds nobody twice
- Each run has a credit limit. Free credits stay within the monthly site allowance; bought ones are limited by what was paid
- A run can be paused, continued, stopped, and undone

**Implementation note (Dec 2026):** `src/lib/researcher/`, `src/lib/server/researcher/`, `src/components/researcher/`. See `docs/AI_RESEARCHER.md`.

---

### Milestone 14: Bring everything the family has ✅ DONE

**User value:** Empty the box of photos and letters, or just talk, and see it become part of the tree.

**Acceptance criteria:**
- Text, speech, photos, letters, certificates, and hand-drawn trees go in together, in any language
- Every person, fact, and link shows the words it came from; nothing is saved before someone has reviewed it
- Originals are kept unchanged; restored photos are separate, labeled copies
- Nobody in a photo is identified by their face

**Implementation note (Dec 2026):** `src/lib/intake/`, `src/lib/server/family/`, `src/components/intake/`. See `docs/FAMILY_MATERIAL.md`. Recordings are not stored, because the deployed Storage rules accept only images and PDFs; the family can download them.

---

### Milestone 15: For the whole family ✅ DONE

**User value:** Relatives who will never edit a tree can read it, hear it, add their memories, and tell it to the children.

**Acceptance criteria:**
- A book anyone with access can read, listen to, and print, in which every statement the app writes has its source
- Questions for one relative that fill gaps in the tree; answers can be recorded and are reviewed before saving; nothing is ever sent
- Storybooks are always labeled as made up and say which parts are true
- Easy to use on a phone, with large type and controls
- No living person's details reach a model, a viewer, or the printed book by default

**Implementation note (Dec 2026):** `src/lib/book/`, `src/components/book/`. See `docs/FAMILY_EXPERIENCE.md`. Storybooks are stored as tree activity records and person files, which the deployed rules already allow.

---

## Out of scope

These are intentionally **not** on the roadmap (see `competitor-analysis.md` for rationale):

- Hosting our own historical records database (research reads public sources instead; see `docs/RESEARCH.md`)
- DNA testing / matching
- Recognizing who is in a photo from their face
- Native mobile apps (responsive web is sufficient for now)
- Newspapers.com / paid archive integrations

---

## Related documents

| Document | Purpose |
|----------|---------|
| [AGENTS.md](./AGENTS.md) | Agent/developer instructions |
| [docs/PAYMENTS.md](./docs/PAYMENTS.md) | AI credits, Stripe setup, webhook, and test steps |
| [docs/AI_ASSISTANT.md](./docs/AI_ASSISTANT.md) | AI assistant setup, env vars, spend cap, privacy, and testing |
| [docs/AI_RESEARCHER.md](./docs/AI_RESEARCHER.md) | AI researcher: how it decides, costs, safety, and setup |
| [docs/FAMILY_MATERIAL.md](./docs/FAMILY_MATERIAL.md) | Adding photos, papers, and memories; photo restoration; costs and privacy |
| [docs/FAMILY_EXPERIENCE.md](./docs/FAMILY_EXPERIENCE.md) | Family book, narration, interviews, and storybooks |
| [docs/RESEARCH.md](./docs/RESEARCH.md) | Free search engine, sources, FamilySearch setup, and data credits |
| [docs/ROADMAP.md](./docs/ROADMAP.md) | Gap analysis vs Ancestry and MyHeritage, and the ordered roadmap |
| [competitor-analysis.md](./competitor-analysis.md) | Archived Ancestry.com market research |
| [LICENSE.md](./LICENSE.md) | GNU AGPL v3 |
| [README.md](./README.md) | Quick start for humans |
