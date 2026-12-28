# AI research assistant

This is the question-and-answer assistant on each person page. The autonomous researcher is described in [AI_RESEARCHER.md](AI_RESEARCHER.md); both share the keys and the monthly budget below.

The assistant lives on each person page under **AI assistant** (owners and editors only). It has three modes:

- **Ask a question.** Answers come only from the person's and their close family's facts, notes, and sources. Every claim cites fact IDs (`F3`), and the cited evidence is shown with its evidence grade.
- **Next research steps.** Lists where the evidence is thin and which record types would close each gap. Below it, **free record searches** link to FamilySearch, Find a Grave, and Chronicling America, prefilled from the tree (built by code, not AI).
- **Polish life story.** Rewrites the generated life story, or a pasted draft, as readable prose. It keeps every date and place as recorded and hedges uncertain facts.

## How it works

```
Browser (person page)
  └─ POST /api/ai/assistant  { treeId, personId, mode, question? }  + Firebase ID token
       1. the server verifies the Firebase ID token (RS256 against Google's keys, issuer/audience = project; email must be verified)
       2. caller must be the tree owner or an editor (trees/{id}.userId or members/{uid}.accessLevel)
       3. server loads the person's family neighbourhood from Firestore itself (≤ 3 links, ≤ 80 people)
       4. living people (no death record and born < 100 years ago, or flagged living) are replaced
          by "[living person]" with only their relationship; their names are scrubbed from notes
          and people who came from FamilySearch are left out, because its terms do not allow its data in an AI
       5. the request's credits are taken; then budget + rate limit are checked and the worst-case cost is reserved (Firestore transactions)
       6. AI SDK generateText → Vercel AI Gateway → model, with a JSON schema for the answer
       7. citations are checked against the data; years and proper nouns that are not in the tree are flagged
       8. actual cost is recorded and the reservation released
```

Code: `src/lib/ai/` (context, prompts, grounding, budget, the framework-free handler) and `src/lib/server/` (token verification, firebase-admin Firestore, usage store, data loading).

Why tokens are not verified with `firebase-admin/auth`: its `jwks-rsa` dependency `require()`s the ESM-only `jose` package, which crashes on Vercel's Node runtime (`ERR_REQUIRE_ESM`). `src/lib/server/verifyIdToken.ts` makes the same checks Firebase documents for ID tokens, using `jose` directly. Firebase Admin is still used for all Firestore access, which is what needs the service account. The routes are in `src/app/api/ai/`.

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Required | Value |
|---|---|---|
| `AI_GATEWAY_API_KEY` | Yes | An AI Gateway API key (Vercel dashboard → AI Gateway → API Keys). **Without it the assistant shows a "turned off" message.** |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Yes | `client_email` from a Firebase service account key (Firebase console → Project settings → Service accounts → Generate new private key) for project `opentreeai` |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Yes | `private_key` from the same JSON. Paste it as is; literal `\n` sequences are also accepted |
| `FIREBASE_ADMIN_PROJECT_ID` | No | Defaults to `NEXT_PUBLIC_FIREBASE_PROJECT_ID` |
| `AI_GATEWAY_MODEL` | No | Defaults to `anthropic/claude-sonnet-5.5` (about $0.03–0.06 per request). `anthropic/claude-haiku-5.5` is about 20× cheaper |
| `AI_MONTHLY_BUDGET_USD` | No | In-app monthly cap. Defaults to 20; can be set lower, and values above 20 are ignored |
| `AI_ASSISTANT_DISABLED` | No | `1` turns the assistant off without removing keys |

Set them for **Preview** (to test on the `dev` preview) and **Production** (when promoting to `main`). Redeploy after adding them.

The service account bypasses Firestore rules, so it only ever runs on the server. Never prefix these with `NEXT_PUBLIC_` and never commit them.

## Credits

Each assistant request costs credits: ask 10, research steps 15, story 20. Everyone starts with 1,000 free credits and can buy more with Stripe. Credits are taken before the model call and refunded if the request fails or the monthly allowance blocks it. See `docs/PAYMENTS.md`.

## The $20/month allowance for free use

Free use by everyone together stays under $20 a month. Credits bought with a live payment are outside it: they are limited by what the buyer paid ([PAYMENTS.md](PAYMENTS.md)). There are two independent limits. Set both.

1. **In-app (enforced by OpenTree).** Each request on free credits reserves its worst-case cost before calling the model: estimated input tokens plus the maximum output tokens, priced at the model's list price. If spent plus reserved would pass $20 for the calendar month (UTC), the request is refused with "This month's free AI use … is used up". After the call, the actual cost is recorded (the gateway-reported cost when available, otherwise tokens × list price).
   - Counters live in `aiUsage/{YYYY-MM}` and `aiUsage/{YYYY-MM}/users/{uid}`. Firestore rules deny all client access (default deny), so only the server can read or change them. No rules change was needed.
   - `paidUsd` in the same document is what buyers' payments covered. It does not count toward the $20.
   - The person page shows "Free AI this month: $x / $20" to people without bought credits.
   - Rate limits: 5 requests per minute, and 60 per day on free credits.
2. **AI Gateway budget (enforced by Vercel, the real backstop).** This limit stops everyone, buyers included, so once packs are sold it must be more than $20: add about $50 for each $99.99 pack expected in a month. Pick one:
   - Dashboard: Vercel → *ignitechannel* team → **AI Gateway → API Keys** → the key used for `AI_GATEWAY_API_KEY` → set a **budget** (at least $20) with a **monthly** refresh, plus 75% and 100% alerts. Alternatively, use **AI Gateway → Budgets** → project `opentree` → monthly.
   - CLI:
     ```bash
     # a dedicated key with its own $20 monthly quota (then put it in AI_GATEWAY_API_KEY)
     vercel ai-gateway api-keys create --name opentree-assistant --amount 20 --refresh-period monthly --alert-thresholds 75,100
     # or a project budget
     vercel ai-gateway budgets set project opentree --amount 20 --refresh-period monthly
     ```
   When the gateway budget is exhausted, the assistant shows "The AI provider budget for this site has been reached."

## Privacy

- The UI shows a notice before first use. You confirm it once per browser, and nothing is sent until you click a button.
- Only the focus person and up to about 40 of their closest relatives are sent, never the whole tree.
- Living people are replaced by `[living person]` with their relationship only: no name, dates, places, or ID. Their full names are also scrubbed from deceased relatives' notes, citations, and stories. Asking about a living person is refused.
- Free text (notes, story text) about deceased people is sent as written. Mentions of living people by first name only are not scrubbed.
- Requests are tagged in AI Gateway with the user ID and `opentree-assistant` for spend reporting.

## Grounding ("never invent facts")

- The system prompt allows only facts from the tree data, requires citations, requires hedged wording for approximate or weak evidence, and treats notes as data rather than instructions.
- Answers are structured JSON (schema-validated). Unknown citation IDs are removed from citation lists and flagged.
- A grounding check flags any year or proper noun in the output that never appears in the tree data, such as an invented ship, town, or relative. It is shown as "Check before using". This is a safety net, not proof.

## Testing

Unit tests (synthetic fixtures only): `npm test` covers context redaction, name scrubbing, grounding, budget and rate limits, config, search links, and the full handler with a mock model (auth, roles, living refusal, cap, rate limit, error mapping).

**Locally, with no keys and no spend** (emulators plus the canned test model):

```bash
npx firebase-tools emulators:start --only auth,firestore --project demo-opentree   # terminal 1
npm run emulator:seed                                                               # terminal 2
NEXT_PUBLIC_FIREBASE_API_KEY=demo-api-key NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-opentree.firebaseapp.com \
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-opentree NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-opentree.appspot.com \
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=0 NEXT_PUBLIC_FIREBASE_APP_ID=demo-app NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIREBASE_ADMIN_PROJECT_ID=demo-opentree \
AI_FAKE_MODEL=1 npm run dev                                                         # terminal 3
```

Sign in as `owner@example.com` / `password123`, open a deceased person, and choose **AI assistant**. `AI_FAKE_MODEL=1` returns canned answers marked "(Local test model)" and is ignored in production. To try a real model locally, drop `AI_FAKE_MODEL` and set `AI_GATEWAY_API_KEY`.

**On the `dev` preview** (after setting the env vars for Preview):

1. Open the preview URL and sign in as the tree owner.
2. Open a **deceased** ancestor, choose **AI assistant**, and accept the notice.
3. Ask "Who were their parents, and what supports that?" Check that the answer cites `F#` chips and that "Evidence cited" lists real facts.
4. Click **Next research steps**, then **Polish life story**. Check that the story keeps the recorded dates and that any "Check before using" items are reasonable.
5. Open a **living** person: the tab says the assistant is unavailable for them.
6. Sign in as a viewer: no AI assistant tab. A direct API call returns 403.
7. In Vercel → AI Gateway → Logs, confirm requests are tagged `opentree-assistant` and spend is in line with the in-app meter.
