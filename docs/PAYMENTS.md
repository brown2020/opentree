# AI credits and Stripe payments

Everything that uses AI takes credits: research, reading and translating photos and papers, photo restoration, narrated books, interviews, storybooks, and the assistant. Everyone starts with free credits and can buy more with Stripe, in one-time packs. Everything else in OpenTree stays free.

The design copies **BotMuseum** (`brown2020/botmuseumai`) as closely as fits OpenTree:

| BotMuseum | OpenTree |
|---|---|
| `src/constants/limits.ts`: `PAYMENT_TIERS`, `CREDITS_PER_TIER`, `DEFAULT_CREDIT_RATE` | `src/lib/credits/config.ts` (same tiers and rates, except Top-Up is 2,000 credits) |
| `src/lib/profile/server-profile.ts`: `INITIAL_FREE_CREDITS = 1000` | `DEFAULT_FREE_CREDITS = 1000`, created on first use |
| `src/lib/payments/actions.ts`: `createPaymentIntent` (server action) | `POST /api/credits/payment-intent` (Bearer ID token, same metadata idea) |
| `src/components/shared/PaymentCheckoutPage.tsx` with Stripe Elements | `src/components/credits/PayForm.tsx`, in the offer dialog and at `/credits/checkout` |
| `/payment-success` → `PaymentConfirmationPage` → `/api/confirm-payment` | `/credits/success` → `ConfirmationPanel` → `POST /api/credits/confirm` |
| `payment-validator.ts` + `simple-payment-confirmation.ts` | `src/lib/credits/payments.ts` + `handlers.ts` |
| `user-credits-service.ts`: transaction over profile + `payments/{pi}` + `users/{uid}/payments/{pi}` | `src/lib/server/creditStore.ts` (same three-document transaction) |
| `credits/server-credits.ts`: atomic debit; `refundCreditsToUser` with a refund key | `debit` / `refund` on the credit store, keyed by request ID |
| `PricingPage.tsx`: balance pill and plan cards | `/credits` page and the header credits badge |
| (no webhook; reconcile route as fallback) | **Added:** `POST /api/stripe/webhook` for payments, refunds, and disputes, through the same idempotent record |

Differences from BotMuseum, on purpose:
- **Auth:** BotMuseum uses a session cookie. OpenTree verifies the Firebase ID token with jose (`src/lib/server/verifyIdToken.ts`), as the AI routes do.
- **Stripe publishable key:** OpenTree serves it from the server at runtime (`GET /api/credits`). Adding or changing keys therefore needs a redeploy but no rebuild-time `NEXT_PUBLIC_` value, and the page shows "Payments are not configured" when it is missing.
- **Stricter verification:** a payment must also carry `metadata.app = "opentree"` (so a shared Stripe account's other apps are ignored), be in USD, have `amount_received == amount`, and be one of the pack amounts. Whether it was live or a test is read from Stripe and recorded.
- **Storage:** balances live in `users/{uid}/billing/credits` rather than on the user document, so they never collide with the client-written user profile.

## Packs, free credits, and costs

| Pack | Price | Credits |
|---|---|---|
| Starter | $9.99 | 1,000 |
| Top-Up | $19.99 | 2,000 |
| Researcher | $49.99 | 5,000 |
| Credit Pack | $99.99 | 10,000 |

These are BotMuseum's tiers, except Top-Up: BotMuseum gives 1,500 credits for $19.99 (fewer per dollar than $9.99), and OpenTree gives 2,000. To change a pack, edit `CREDITS_PER_TIER` in `src/lib/credits/config.ts`.

- **Free credits:** 1,000 per account, granted the first time the account's balance is read. Override with `AI_FREE_CREDITS`; this only affects accounts created afterwards.
- **Cost per assistant request:**

  | Request | Credits | Override |
  |---|---|---|
  | Ask a question | 10 | `AI_CREDITS_ASK` |
  | Next research steps | 15 | `AI_CREDITS_RESEARCH` |
  | Polish life story | 20 | `AI_CREDITS_STORY` |

  At about 1¢ per credit, that is roughly 2–4× the model cost of a request.
- **AI researcher:** the user chooses 150, 500, 1,000, 2,500, 5,000, or 10,000 credits per run. They are taken when it starts, and what was not used is given back when it pauses or ends (once, through the same ledger entry). One dollar of AI cost is 200 credits (`AI_RESEARCH_CREDITS_PER_USD`, never below 110, so that nobody can use more than they paid).
- Credits are taken before the model is called and **refunded automatically** if the request fails or the monthly allowance blocks it (once per request, guarded by a ledger entry).

## The offer

The $99.99 pack is offered as one payment for the whole experience, on `/credits` and in a dialog (`src/components/credits/CreditOffer.tsx`). The dialog opens from a short note (`CreditsHint`) that appears only when someone has too few credits for what is in front of them: starting or continuing research, adding photos and papers, restoring a photo, a natural voice, an interview, a storybook, or the assistant. The smaller packs are listed below it. The person pays without leaving the page and goes on where they were. If their bank takes them to its own page, `/credits/success` links back to where they started (`return` in the address, only ever a path on this site), and the research size and question they had chosen are filled in again.

## Who pays for AI use

| Credits | Paid for by | Limit |
|---|---|---|
| Free, test, and older purchases Stripe has not confirmed yet | The site | $20 a month for everyone together (`AI_MONTHLY_BUDGET_USD`) |
| Bought, confirmed by Stripe in live mode | The buyer's own payment | What they paid. Not part of the $20 |

- **Bought credits work when the $20 is used up.** This holds for all four packs and every feature. Free credits are used first, so that bought ones last longest. One piece of work can use both.
- **Nobody can cost more than they paid.** Each payment also adds its dollar amount to the buyer's wallet. Each piece of work sets aside its worst-case cost from there first, and the unused part goes back. When the dollars are gone, bought credits stop, whatever the balance says. At 200 credits per dollar, 10,000 credits is about $50 of AI use for $99.99.
- **Rate limits:** 5 requests a minute for everyone. The limit of 60 a day applies only to free use.
- **Everything happens in one Firestore transaction** on the person's wallet (`users/{uid}/billing/credits`): two requests at the same moment cannot use the same credits, and running anything twice changes nothing. If a request dies, its credits come back after 10 minutes, and the most it could have cost still counts.
- The arithmetic is in `src/lib/credits/wallet.ts` (pure), `store.ts` (transactions), and `hold.ts` (one piece of work).

### Credits bought before this

Older purchases were recorded without saying whether they were live or test payments. The next time their owner opens OpenTree, the server asks Stripe about each one. What is left of a live purchase becomes bought credits, with the matching share of the money. What is left of a test purchase becomes test credits. If Stripe cannot be reached, nothing changes and it is asked again later; until then these credits work within the $20. No migration is needed.

### Test payments

The preview and production share one database, so test money is kept apart:

- Test purchases go to a separate test balance. Production never shows it or spends it.
- On the preview, test credits work but stay within the $20 a month, because no money came in. A test $99.99 pack can therefore not start the two largest research sizes, and the page says why.
- If the production site is given a test key, it sells nothing.

### Refunds and disputes

- **Refund in Stripe:** the same share of the pack is taken back. A half refund of 10,000 credits takes 5,000. Bought credits stop at zero: ones already used are not charged for, and free credits are left alone.
- **Dispute:** the pack's credits are taken back when it opens, and returned if the site wins. New purchases are paused while a dispute leaves credits owing.
- **Research that is running** on that money stops at its next step. What it had found stays.
- The state always comes from Stripe, never from the event itself, so events may arrive twice or in the wrong order. If the webhook misses one, it is found when the person next starts a research run.

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Required for | Value |
|---|---|---|
| `STRIPE_SECRET_KEY` | Purchases | `sk_test_…` for Preview, `sk_live_…` for Production |
| `NEXT_PUBLIC_STRIPE_KEY` | Purchases | Publishable key `pk_test_…` / `pk_live_…` (BotMuseum's name) |
| `STRIPE_WEBHOOK_SECRET` | Webhook backup | `whsec_…` from the webhook endpoint you create in Stripe |
| `NEXT_PUBLIC_STRIPE_PRODUCT_NAME` | Optional | Shown on the Stripe payment; defaults to "OpenTree AI credits" |
| `AI_FREE_CREDITS`, `AI_CREDITS_ASK`, `AI_CREDITS_RESEARCH`, `AI_CREDITS_STORY` | Optional | Override the defaults above |

The Firebase Admin variables from `docs/AI_ASSISTANT.md` (`FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`) are also required, because balances are stored with the Admin SDK.

Without the Stripe keys, everything still works except buying: the credits page shows "Payments are not configured yet", and the purchase routes return `503 payments_not_configured`.

## Stripe webhook

- **URL:** `https://<your-domain>/api/stripe/webhook`. For the dev preview, use `https://opentree-git-dev-ignitechannel.vercel.app/api/stripe/webhook`. If Vercel Deployment Protection is on for previews, add a protection bypass or test the webhook on production.
- **Events:** `payment_intent.succeeded`, `charge.refunded`, `charge.refund.updated`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.
- Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.

The redirect confirmation adds credits immediately. The webhook covers buyers who close the tab before the redirect. Both use the same transaction keyed by the PaymentIntent ID, so credits are never added twice.

## Firestore

- **Rules** (`firestore.rules`): the owner can **read** `users/{uid}/billing/credits`, `users/{uid}/payments/*`, and `users/{uid}/creditLedger/*`. Every client **write** to them, and all access to `payments/*` and `aiUsage/*`, is denied. Only the Admin SDK writes credits. The default-deny rule already blocked these writes; the new rules make the read access and the denial explicit.
  - Deploy with `firebase deploy --only firestore:rules`. The app works before deploying (it reads balances through `/api/credits`), but deploy anyway so the owner-read rules exist.
- **Indexes:** none needed (purchase history orders a per-user subcollection by `createdAt`, which uses an automatic single-field index).

## Test with Stripe test mode

1. In Stripe (test mode), copy the test secret and publishable keys into the Vercel **Preview** env (`STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`), and redeploy `dev`.
2. Create a webhook endpoint for `/api/stripe/webhook` with the events above, put its secret in `STRIPE_WEBHOOK_SECRET`, and redeploy.
3. Sign in on the preview. The header shows **1,000 credits** for a new account.
4. Open **AI credits** (header badge or sidebar), choose **Starter $9.99**, and pay with card `4242 4242 4242 4242`, any future date, and any CVC.
5. The page says "1,000 credits added", and the purchase appears in the purchase history. The balance rises by 1,000 once. In Stripe → Webhooks, the event shows a 200 with `"action":"duplicate"` (or `granted` if the webhook arrived first).
6. Refund the payment in Stripe (test mode). The purchase shows **Refunded** and the balance drops by 1,000.
7. Declined card `4000 0000 0000 0002`: the checkout shows the decline and no credits are added. 3-D Secure card `4000 0025 0000 3155`: complete the challenge and credits are added.
8. Use the AI assistant: each request lowers the balance by its cost. With too few left, a note says so and offers **Get credits**.
9. Locally, you can replay an event with the Stripe CLI: `stripe listen --forward-to localhost:3000/api/stripe/webhook`, then `stripe trigger payment_intent.succeeded`. A triggered event lacks OpenTree's metadata and is correctly ignored (`ignored_other_app`). Real purchases carry the metadata.

## Test without Stripe

`tests/e2e/credits-local.spec.ts` buys packs, is declined, returns from a bank's page, researches, and is refunded, with a stand-in for Stripe (`tests/e2e/helpers/stripe-mock.ts`). `STRIPE_MOCK_URL` points the server at it. It is ignored on Vercel and with a live key. `npm run test:rules` runs the wallet transactions against the Firestore emulator.

## Before release

1. **AI Gateway:** the keys `opentree-assistant` (preview) and `opentree-assistant-prod` have their own $20 monthly limits, which stop buyers too. Raise the production one to $20 plus about $50 for each $99.99 pack expected in a month ($5 for each $9.99), and keep the gateway balance funded.
2. **Stripe:** add the events above to the webhook endpoints.
3. **Production keys:** `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`, and `STRIPE_WEBHOOK_SECRET` must be the live ones, or production sells nothing.
