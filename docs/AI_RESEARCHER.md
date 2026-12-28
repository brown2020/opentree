# AI researcher

Press **Grow my tree** and choose **AI researcher**. A strong model works through the family one ancestor at a time: it searches the web, opens pages and old books, reads scanned documents, and proposes what it finds. A second model from a different maker then checks every proposal against the source before anything is saved. It needs no FamilySearch access.

## What happens in a run

1. **Pick who to research.** The direct line back comes first, then the families married into, then brothers, sisters, and children. Three people are researched at a time, and everyone found joins the list.
2. **Research one person.** The model gets what the tree says about them, name variants (spellings, translations, Americanized forms), and the archives that suit their country and period. Its tools: web search, the open sources in [RESEARCH.md](RESEARCH.md), open a page, search inside a long book, and read a scan.
3. **Propose.** A proposal must quote the source word for word. Code checks that the quote is really on the page, that it names the person, that each date and place appears in the source, that the ages are possible, and that nobody could be living.
4. **Challenge.** The checking model sees the source text, not the researcher's reasoning as fact, and has to look for what is wrong with the link. Small differences between books, such as a day or a misprint, are noted on the saved link and do not hold it back.
5. **Decide.**

| Result | What happens |
|---|---|
| Supported by the source, and nothing puts the link in doubt | Saved to the tree with the quote, the link, and the reason |
| Likely, or only another family tree or a single search excerpt says so, or it conflicts with a date in the tree | **Probable** lead, outside the tree |
| Doubtful, or the tree already has a different parent | **Possible** lead, outside the tree |
| Contradicted, or the quote is not in the source | Dropped |

A lead joins the tree only when a family member presses **Add to the tree**. A dismissed lead is not offered again, and a person you delete is not added back. Before adding anyone, code looks for the same person already there by another route, such as a wife's child who is not yet joined to her husband, so that branches meet instead of doubling. When a person yields nothing, they get a second attempt with a different idea, and the other branches carry on. **Undo** removes what a run added and keeps anything you have edited since.

## After the page closes

On Vercel, each run is a message on the `ai-research` queue ([Vercel Queues](https://vercel.com/docs/queues), in public beta). A worker holds the run for up to about four minutes, saves its place, and hands over to the next one, so a run needs no open page. If a worker dies, the message is delivered again, and people already saved are not added twice.

If the queue cannot be reached, the run moves on one slice at a time and an open tree page wakes it when it has been quiet for 100 seconds. In that case it does pause while nobody has the tree open. With `npm run dev`, the server process does the work.

## Cost controls

- **Per run.** The user picks 150, 500, 1,000, 2,500, 5,000, or 10,000 credits before starting. They are taken up front, and what is not used comes back when it pauses or ends. A run cannot go past them: each person's worst-case cost is set aside before work on them begins.
- **Who pays.** Free credits share the site's $20 a month. Bought credits are paid for by the buyer's own payment and go on when the $20 is used up ([PAYMENTS.md](PAYMENTS.md)). A run can use both: the free ones go first. The two largest sizes can cost more than $20, so they always need bought credits.
- **Rate.** One dollar of AI cost is 200 credits (`AI_RESEARCH_CREDITS_PER_USD`).
- One run per tree at a time.
- **Pause** finishes the people being looked into, gives the unused credits back, and keeps the place. **Go on** takes them again and carries on, for the person who started it. **Stop** ends the run after the current step. **Undo** works on a paused or finished run, however large.
- A refund or dispute of the payment behind a run stops it. What it had found stays.

## Safety

- **Living people** are left out of everything a model sees, and are never added. People with an unknown death and a possibly recent birth count as living.
- **FamilySearch data** is left out too: its terms do not allow it to be given to an AI without written permission. People who came from FamilySearch are skipped.
- **Pages are treated as untrusted.** Text a reader could not see is removed, page text is marked as source material rather than instructions, and the model can only open addresses that came up in a search or on a page it read. Whatever a page says, code decides what is saved.
- **Only public internet addresses** are opened, checked on the address actually connected to and again on each redirect (`src/lib/server/researcher/safeFetch.ts`). Size, time, and file types are limited.
- **Site rules are respected.** `robots.txt` is followed. Sites that need an account, charge for access, or do not allow automated reading (Ancestry, MyHeritage, FamilySearch, Find a Grave, Newspapers.com, and others) are never opened.
- Only the owner and editors can start, stop, or undo research. This is checked again before each save.

## Setup

It uses the same `AI_GATEWAY_API_KEY` and Firebase Admin variables as the assistant. Optional:

| Name | Default |
|---|---|
| `AI_RESEARCHER_MODEL` | `anthropic/claude-sonnet-5.6` |
| `AI_RESEARCH_CHECK_MODEL` | `openai/gpt-6.1-terra` |
| `AI_DOCUMENT_MODEL` | `google/gemini-3.8-flash` |
| `AI_SEARCH_MODEL` | `openai/gpt-6-luna` |
| `AI_RESEARCH_CREDITS_PER_USD` | `200` |

Web search is AI Gateway's Parallel search in its fast mode, which Vercel lists as free through January 31, 2027 and at $5 per 1,000 searches after that. No Firestore rule or index changes are needed: private run state is in `aiResearch/{runId}`, which clients cannot read, and everything the family sees is in `trees/{treeId}/activity`.

## Code

| Path | What it holds |
|---|---|
| `src/lib/researcher/` | The run loop, researcher and checker prompts, proposal checks, name variants, archive guide, client session |
| `src/lib/server/researcher/` | Safe page reading, real tools, run storage, worker, scripted stand-in |
| `src/app/api/ai/researcher`, `src/app/api/queues/ai-research` | The app's route, and the queue's |
| `src/components/researcher/` | The panel |

## Testing

`npm test` covers the checks, the run loop, page safety, and prompt privacy with invented families. With `AI_FAKE_MODEL=1` (ignored in production) the panel runs a scripted model over made-up sources and says so; `tests/e2e/researcher-local.spec.ts` uses it for a full run on the emulators.

### Live trial, December 2026

Three runs at 500 credits each, on the emulators, about two people who were not famous. Everything except the models and the web search was the real code: loop, prompts, page reading, checks, credits, and saving. **The configured models were not used**, because no gateway key was available. Claude Sonnet 5.6 and Claude Opus 5.6 agents stood in for the researcher and the reviewer, and another search tool stood in for the gateway's. Costs are estimates (four characters per token, list prices), not bills.

| Run | Given | Added | Checked afterwards | Time, estimated cost |
|---|---|---|---|---|
| 1 | Ezra Eastman, 1798–1884, New Hampshire | 14, of whom 4 were duplicates | Led to fixes in how sources are counted and relatives are recognized | 24 min, $2.50 |
| 2 (after the fixes) | The same | 88, up to 5 generations back, no duplicates found | 25 picked at random: every family link agrees with the cited books; one birth date (Simeon Abbott, 18 or 8 September 1724) follows the weaker source | 22 min, $2.48 |
| 3 | Aagje Kloosterman, 1822, Zeeland | 25, of whom 1 was a duplicate | Every link agrees with the archive's own record data; the duplicate came from reading "before 1780" as 1780, since fixed | 23 min, $2.48 |

New England and Zeeland are unusually well covered by free sources, so expect less elsewhere. Run 2 repeats the person whose first run guided the fixes. Reading scans and the Vercel queue have not been tried live.
