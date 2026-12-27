# Family research: the free search

This page covers the **free search**, which uses open databases and no AI. The AI researcher, which reads the web, books, and documents, is described in [AI_RESEARCHER.md](AI_RESEARCHER.md).

Press **Grow my tree** and choose **Free search** (or sketch a family from the dashboard) and OpenTree looks for relatives in public sources, saves what is well supported, and asks about the rest.

## What it does

1. **Finds a starting point.** The nearest people in the tree who have died and have a full name. Living people are never looked up, and their names are never sent anywhere.
2. **Matches them** by name, dates, and places. A clear match is linked; a plausible one waits under "To review".
3. **Climbs the line** in parallel: parents, their parents, spouses and siblings, up to 300 people and 12 generations per run. "Keep going" continues from there.
4. **Checks archive records** for people with Dutch or Belgian places (civil birth and marriage registers).
5. **Adds stories**: biographies and freely licensed portraits, with credit.

Every person, fact, and family link keeps its source, a link to it, and a sentence saying why it was accepted. Links the source marks as presumed or disputed, competing parents, and impossible dates are never saved automatically.

## Saving, resuming, and undo

- The engine runs in the browser (`src/lib/research/engine.ts`) and writes with the user's own permissions, so the deployed Firestore and Storage rules apply unchanged. No rules or index changes are needed.
- Each step is one transaction of at most ten writes that includes its own journal entry in `trees/{treeId}/activity` (`type: 'research'`). A step is either fully saved, with its journal entry, or not at all.
- After a reload or a visit elsewhere, the run continues from the journal. The free search pauses while OpenTree is closed.
- **Undo** removes what a run added. People you have since edited, linked, or added media to are kept. Values are only ever filled in when they were empty, so your own entries are never overwritten.
- Only the owner and editors can research a tree.

## Sources

| Source | Used for | Key needed | Checked against the live service |
|---|---|---|---|
| [Wikidata](https://www.wikidata.org) | Linked families, dates, places, famous relatives | No | Yes |
| [Wikipedia](https://en.wikipedia.org) | Biographies (CC BY-SA, credited) | No | Yes |
| [Wikimedia Commons](https://commons.wikimedia.org) | Portraits; only free licenses are accepted | No | Yes |
| [Open Archives](https://www.openarchieven.nl/?lang=en) | Dutch and Belgian birth and marriage records | No | Yes |
| [Internet Archive](https://archive.org) | Published family histories, as links | No | Yes |
| [FamilySearch Family Tree](https://www.familysearch.org) | Shared branches going back many generations | **Yes** | **No.** Written from its documentation and tested with invented responses only |

**What to expect.** The open sources are strong for families with notable members (colonial New England, European nobility, public figures) and for the Netherlands and Belgium. For most other families they hold little, and the app says so. FamilySearch is what would cover ordinary families everywhere.

WikiTree, WeRelate, and the Library of Congress refused or timed out on automated requests when tried, so the app does not query them. Newspapers are offered as search links only.

## Connecting FamilySearch

The app shows "Not set up" until these server-side variables exist:

| Name | Purpose |
|---|---|
| `FAMILYSEARCH_CLIENT_ID` | The app key FamilySearch issues |
| `FAMILYSEARCH_ENV` | Optional; `beta` uses the test system |
| `FAMILYSEARCH_REDIRECT_URI` | Optional; defaults to `{origin}/api/research/familysearch/callback` |

To get a production key, FamilySearch requires:

1. A registered business or nonprofit, and a developer account at [developers.familysearch.org](https://developers.familysearch.org).
2. A signed Compatible Product Affiliate Agreement.
3. Their Compatibility Review and Security Assessment.
4. The Production App Key Request and Use Agreement, with the exact redirect address of each deployment.

Users then sign in to FamilySearch themselves (OAuth with PKCE). The token stays in an `httpOnly` cookie. OpenTree only reads from FamilySearch; it has no code that writes there. FamilySearch does not offer search of its historical records through the API, only the shared tree. Check the live integration on `beta` before turning it on in production.

## Server routes

`src/app/api/research/` proxies the sources because several of them do not allow browser requests, and so that limits apply in one place. Every route needs a signed-in, verified user and is rate limited. Requests go only to the hosts listed in `src/lib/server/research/http.ts`, over HTTPS, without following redirects, with size and time limits. No route accepts a URL.

The free search uses no AI, so it costs no credits and does not touch the AI budget.

## Map and passenger data

- Places (`public/geo/gazetteer.txt`, built by `scripts/build-gazetteer.ts`): [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), credited on every map; [Natural Earth](https://www.naturalearthdata.com) and the US Census Bureau Gazetteer, both public domain.
- Map outlines: `world-atlas` and `us-atlas`, made from Natural Earth and US Census data.
- Place names are looked up in the browser. Nothing about the family is sent to a map service.
- The Mayflower and Fortune passenger lists are in `src/lib/tree/passengers.ts`.
- World events on person pages are a short fixed list in `src/lib/person/history.ts`. They are context, not facts about the person.

## Testing

Unit tests use invented families (`src/lib/research/testkit.ts`). `tests/e2e/research-local.spec.ts` runs sketch, research, reload, review, and undo in a browser against the emulators with the real security rules. It is skipped on deployed previews because it creates trees.
