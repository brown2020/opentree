# OpenTree vs Ancestry and MyHeritage: gap analysis and roadmap

*December 2026. Based on a read of the whole codebase and a run of every flow against the Firebase emulators with a 3,050-person synthetic Ancestry-style tree. `spec.md` remains the product spec; this file covers where OpenTree stands against the incumbents and what to build next.*

## Where OpenTree can win

Ancestry and MyHeritage win on **record collections** (billions of indexed records, hints from them, DNA). OpenTree will not out-index them. It can beat them on:

0. **Doing the research.** The incumbents show hints to accept one at a time. OpenTree's AI researcher reads the web, books, and documents itself, has a second model challenge each find, saves what is well supported with the quoted source, and keeps leads apart. A free search does the same from open databases. See [AI_RESEARCHER.md](AI_RESEARCHER.md) and [RESEARCH.md](RESEARCH.md).
1. **Trust.** Every fact graded by the evidence behind it. Other people's trees are never treated as evidence, which matters because copied tree errors are the main data-quality problem on both incumbents.
2. **Owning the data.** Free, open source, and a lossless GEDCOM round trip plus a media ZIP. No paywall on any feature. Ancestry charges for Pro Tools (Tree Checker, Tree Mapper, charts) and MyHeritage charges for Tree Consistency Checker and Theory of Family Relativity.
3. **Explanations, not black boxes.** A relationship shown as the actual chain of people, a life story where every sentence cites its source, and data-quality suggestions that say why.
4. **AI grounded only in your tree.** Assistants that answer from the tree's own facts and cite them, with living people excluded by construction. Neither incumbent does this today.

## Gap analysis

Status: **Ahead** / **Parity** / **Behind** compared with the better of Ancestry and MyHeritage. "New" marks work in this PR.

| Area | OpenTree today | Incumbents | Status |
|---|---|---|---|
| Tree views at scale | Pedigree, **fan chart (new)**, descendants, family group, and connected views. Pan and zoom without React re-renders; instant on 3,000+ people | Pedigree, fan, descendant; Ancestry's family view is slow on big trees | Parity (fan is new) |
| Fan chart | Full-screen, 2–19 generations including the center, coloured by grandparent line. Dense trees stop at a complete ring before exceeding 8,191 slots; re-center to explore further. Dashed wedges mark missing parents. Shows ancestors found per generation | Ancestry and MyHeritage fan charts have no missing-ancestor signal | Ahead |
| Timeline and map | **New Places & time view:** ancestral journey by generation, border crossings on the direct line, migration routes, births by decade by country. **Family map:** journeys by generation with a time slider, and a map on each person page that follows their life | Ancestry has a LifeStory map per person and Tree Mapper (paid); MyHeritage has a per-person map | Ahead |
| Person pages and stories | Facts timeline with family events, sources, media, notes, and a **generated life story with footnotes (new)** | Ancestry LifeStory: narrative, historical context, and map. MyHeritage has a profile and timeline | Ahead on citations and on the map that follows the story; parity on historical context |
| For the whole family | **New:** a family book to read, listen to, or print, with everyone from A to Z; interviews with questions worked out from the tree's gaps; labeled children's storybooks | Book and chart printing services; some AI narration | Ahead on sources in the book, on gap-filling questions, and on labeling what is made up; no printing service |
| Sources and evidence | Sources and citations imported, shown, and exported. **Per-fact evidence grades (new):** strong / moderate / weak / unsourced, based on source type, independence, and GEDCOM QUAY. No manual source editor yet | Sources attach from record hints; no evidence grading | Ahead on grading, behind on adding sources by hand |
| Data quality | **New Research hub:** tree-health score, research hints on the direct line, date problems, side-by-side duplicate review, and "not a problem" dismissals. Nothing is ever merged automatically | Ancestry Tree Checker (paid Pro Tools); MyHeritage Consistency Checker | Ahead (free, explained, and includes research hints) |
| Missing-parent hints | **New.** End-of-line ancestors with record types worth searching (census years, vital records, immigration) | Record hints from their own databases | Ahead on automation (whole branches added with reasons) where open sources cover the family; far behind on record volume until FamilySearch is connected |
| Search and filtering | Name prefix plus Soundex, birth and death ranges, place, gender, living; surname and place indexes | Similar, plus searching other users' trees and records | Parity within one tree |
| Relationship calculator | **New path view:** the chain of people, a plain-English explanation of each step, defaults to the home person, and the relationship to the home person on every person page | Ancestry shows the relationship plus a short path; MyHeritage shows the relationship | Ahead |
| GEDCOM fidelity | 5.5.1 import and export with vendor tags preserved, Ancestry `_APID`/`_FREL`/`_MREL`/`_MTTAG`, qualified dates, step/adoptive links. Tested on a 3,050-person synthetic round trip | Ancestry exports are lossy (no media); MyHeritage is similar | Ahead |
| Media and photos | **New:** drop in many photos, papers, and memories at once; writing is transcribed and translated, people and facts are found and matched, and everything is reviewed before saving. Restoration beside the untouched original. Upload, gallery, documents; GEDCOM media links kept. No face tagging | Photo enhance, colourise and animate (MyHeritage), scanning apps, face tagging, handwriting transcription | Ahead on turning papers into a sourced tree; behind on face tagging |
| Collaboration and privacy | Owner / editor / viewer roles, email invites (including pending), public read-only link, activity feed. Living people (no death record and born less than 100 years ago) are redacted for viewers, guests, and exports | Similar roles; comments; notifications; living people hidden | Parity; behind on comments, real-time updates, and notifications |
| AI | Deterministic, cited life story; **AI research assistant (Q&A, research steps, story polish) grounded in tree data with citations, living people redacted, free use within $20/month** | MyHeritage AI Record Finder and photo tools; Ancestry AI summaries | Ahead on grounding and privacy; behind on record matching |
| Performance at 3,000+ people | Every view is computed client-side in linear time (fan layout under 200 ms, migrations under 300 ms in tests). One full tree load is about 2 reads per person | Server-rendered; big trees are slow to navigate on Ancestry | Ahead on interaction, behind on first load |
| Mobile UX | Responsive layouts; charts support touch pan and zoom; tab bars scroll | Native apps | Behind (no offline mode or native app) |
| Accessibility | Chart cards and fan wedges are keyboard-focusable with ARIA labels; tabs use ARIA roles; dark mode | Mixed | Parity; needs an audit (see below) |
| Onboarding | Sketch a family or pick a famous one, then watch it grow; GEDCOM import with preview | Guided onboarding plus hints from day one | Ahead when the sources know the family; behind otherwise |

## What the December insights release added

- **Fan chart.** `src/lib/tree/fanChart.ts` and `components/tree/charts/FanChart.tsx`. Ahnentafel layout, upright labels, per-generation completeness, and empty wedges that open a research prompt.
- **Relationship path.** `src/lib/tree/relationshipPath.ts`. Goes through the closest common ancestor, or the shortest chain of family links for relatives by marriage. The calculator modal shows the chain and a plain-English explanation; person pages show the relationship to the home person.
- **Research hub.** `src/lib/tree/researchHub.ts` and `views/ResearchHubView.tsx`. Health score, direct-line research hints with record-type suggestions, date problems, and duplicate comparison with differences highlighted. Dismissals are kept in the browser (no Firestore writes).
- **Evidence grading.** `src/lib/person/evidence.ts`. Classifies sources as record, index, authored, or tree, and grades each fact. Shown as badges and a summary bar on the person page.
- **Life story.** `src/lib/person/lifeStory.ts` and `components/person/LifeStoryCard.tsx`. A narrative built only from tree facts, footnoted to the Sources list. It lists gaps instead of guessing, separates step-children, and has a copy-as-text option.
- **Places & time.** `src/lib/tree/migrations.ts` and `views/PlacesTimeView.tsx`. Ancestral journey, border crossings, migration routes, and births by decade.

All of these read the privacy-redacted people list. Viewers and public guests therefore never see living people's details in the new views, the same as in existing views. No Firestore rules, indexes, or production data changed.

## Roadmap (ordered by leverage)

1. ✅ **Grounded AI research assistant** (done on `dev`, December 2026): ask questions, get next research steps, and polish life stories, grounded in tree data with citations. Living people are redacted server-side, free use is capped at $20/month, and only owners and editors can use it. See `docs/AI_ASSISTANT.md`. Follow-ups: tree-wide questions beyond one family neighbourhood, an opt-in to include living people for owners, and tree-wide story polishing. Polished stories can be kept as the biography.
2. ✅ **AI life-story polish** (part of the assistant). Invented years and names are flagged rather than rejected; a stricter "reject and retry" mode is a follow-up.
3. **Manual source and citation editor**, with an evidence grade preview. Milestone 10 in `spec.md` is still partial.
4. ✅ **Map view** (done on `dev`, December 2026): offline gazetteer, animated journeys, per-person map. No map service sees the family's places.
5. **Assisted merge** for duplicate pairs the user confirms. Preview the merged person, move relationships and media, and keep an undo log. Never automatic (Milestone 9).
6. ✅ **Automatic research** (done on `dev`, December 2026): the free search in `RESEARCH.md` and the autonomous **AI researcher** in `AI_RESEARCHER.md`. **Next, in order:** FamilySearch approval and a live check on its test system, which would cover far more families than any other step; then more national archives with open APIs.
7. **Real-time collaboration.** `onSnapshot` listeners (Milestone 8), comments on people and facts, and notifications for collaborators.
8. **Server-side living-person redaction** for public trees. Today the public person document still exposes name, gender, and isLiving through the Firestore API.
9. **Faster first load on large trees.** A per-tree summary document (or chunked person bundles) to avoid about 6,000 reads on every visit to a 3,000-person tree; cache in IndexedDB for offline viewing.
10. **Accessibility audit.** Screen-reader walkthrough of the charts (offer a list alternative for the fan and pedigree), a colour-contrast pass on fan branch colours, and a reduced-motion setting.
11. **Fan chart and life story on the public read-only view**, and a printable fan chart (SVG/PDF), extending the existing pedigree export.
12. ✅ **First-session moment** (done on `dev`, December 2026) for sketched families. Still to do: after a GEDCOM import, open the Research hub overview and the fan chart for the home person, so the user immediately sees what is known and what to research next.
13. ✅ **Media** (done on `dev`, December 2026): bulk photos, letters, and memories, read and matched to people. See `FAMILY_MATERIAL.md`. Still to do: marking where each person stands in a photo, a photo timeline, and keeping recordings (needs a Storage rule for audio).
14. ✅ **For the whole family** (done on `dev`, December 2026): the family book with narration, interviews, and storybooks. See `FAMILY_EXPERIENCE.md`. Still to do: keeping interview recordings in the tree (same Storage rule), and the book on the public read-only view.
15. ✅ **One pack for everything** (done on `dev`, December 2026): the $99.99 pack is offered where people start or run low, bought credits work beyond the free monthly allowance, and research can run to 10,000 credits with pause. See `PAYMENTS.md`, including its release steps. Still to do: an email when a long run finishes.
