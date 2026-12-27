# AI credits and Stripe payments

The AI research assistant and the AI researcher use credits. Everyone starts with free credits and can buy more with Stripe. Everything else in OpenTree stays free.

The design copies **BotMuseum** (`brown2020/botmuseumai`) as closely as fits OpenTree:

| BotMuseum | OpenTree |
|---|---|
| `src/constants/limits.ts`: `PAYMENT_TIERS`, `CREDITS_PER_TIER`, `DEFAULT_CREDIT_RATE` | `src/lib/credits/config.ts` (same tiers and rates, except Top-Up is 2,000 credits) |
| `src/lib/profile/server-profile.ts`: `INITIAL_FREE_CREDITS = 1000` | `DEFAULT_FREE_CREDITS = 1000`, created on first use |
| `src/lib/payments/actions.ts`: `createPaymentIntent` (server action) | `POST /api/credits/payment-intent` (Bearer ID token, same metadata idea) |
| `src/components/shared/PaymentCheckoutPage.tsx` with Stripe Elements | `src/components/credits/CheckoutPanel.tsx` at `/credits/checkout` |
| `/payment-success` → `PaymentConfirmationPage` → `/api/confirm-payment` | `/credits/success` → `ConfirmationPanel` → `POST /api/credits/confirm` |
| `payment-validator.ts` + `simple-payment-confirmation.ts` | `src/lib/credits/payments.ts` + `handlers.ts` |
| `user-credits-service.ts`: transaction over profile + `payments/{pi}` + `users/{uid}/payments/{pi}` | `src/lib/server/creditStore.ts` (same three-document transaction) |
| `credits/server-credits.ts`: atomic debit; `refundCreditsToUser` with a refund key | `debit` / `refund` on the credit store, keyed by request ID |
| `PricingPage.tsx`: balance pill and plan cards | `/credits` page and the header credits badge |
| (no webhook; reconcile route as fallback) | **Added:** `POST /api/stripe/webhook` for `payment_intent.succeeded`, through the same idempotent grant |

Differences from BotMuseum, on purpose:
- **Auth:** BotMuseum uses a session cookie. OpenTree verifies the Firebase ID token with jose (`src/lib/server/verifyIdToken.ts`), as the AI routes do.
- **Stripe publishable key:** OpenTree serves it from the server at runtime (`GET /api/credits`). Adding or changing keys therefore needs a redeploy but no rebuild-time `NEXT_PUBLIC_` value, and the page shows "Payments are not configured" when it is missing.
- **Stricter verification:** a payment must also carry `metadata.app = "opentree"` (so a shared Stripe account's other apps are ignored), be in USD, have `amount_received == amount`, and be one of the pack amounts.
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
- **AI researcher:** the user chooses 150, 500, or 1,000 credits per run. They are taken when it starts, and what was not used is given back when it ends (once, through the same ledger entry). One dollar of AI cost is 200 credits (`AI_RESEARCH_CREDITS_PER_USD`).
- Credits are taken before the model is called and **refunded automatically** if the request fails or the monthly AI cap blocks it (once per request, guarded by a ledger entry).
- The **$20/month app-wide AI cap** and the **per-user rate limits** (5 per minute, 60 per day) still apply as a safety net. Buying credits does not raise the cap.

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
- **Event:** `payment_intent.succeeded` (only this one is needed).
- Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.

The redirect confirmation adds credits immediately. The webhook covers buyers who close the tab before the redirect. Both use the same transaction keyed by the PaymentIntent ID, so credits are never added twice.

## Firestore

- **Rules** (`firestore.rules`): the owner can **read** `users/{uid}/billing/credits`, `users/{uid}/payments/*`, and `users/{uid}/creditLedger/*`. Every client **write** to them, and all access to `payments/*` and `aiUsage/*`, is denied. Only the Admin SDK writes credits. The default-deny rule already blocked these writes; the new rules make the read access and the denial explicit.
  - Deploy with `firebase deploy --only firestore:rules`. The app works before deploying (it reads balances through `/api/credits`), but deploy anyway so the owner-read rules exist.
- **Indexes:** none needed (purchase history orders a per-user subcollection by `createdAt`, which uses an automatic single-field index).

## Test with Stripe test mode

1. In Stripe (test mode), copy the test secret and publishable keys into the Vercel **Preview** env (`STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_KEY`), and redeploy `dev`.
2. Create a webhook endpoint for `/api/stripe/webhook` with event `payment_intent.succeeded`, put its secret in `STRIPE_WEBHOOK_SECRET`, and redeploy.
3. Sign in on the preview. The header shows **1,000 credits** for a new account.
4. Open **AI credits** (header badge or sidebar), choose **Starter $9.99**, and pay with card `4242 4242 4242 4242`, any future date, and any CVC.
5. You land on `/credits/success`, which shows "1,000 credits added · balance 2,000". The purchase appears in **Purchase history**.
6. Reload `/credits/success?...`: it says the payment was already confirmed, and the balance does not change. In Stripe → Webhooks, the event shows a 200 with `"action":"duplicate"` (or `granted` if the webhook arrived first).
7. Declined card `4000 0000 0000 0002`: the checkout shows the decline and no credits are added. 3-D Secure card `4000 0025 0000 3155`: complete the challenge and credits are added.
8. Use the AI assistant: each request lowers the balance by its cost. With a balance below the cost, the assistant says "This request needs N credits…" and offers **Buy credits**.
9. Locally, you can replay an event with the Stripe CLI: `stripe listen --forward-to localhost:3000/api/stripe/webhook`, then `stripe trigger payment_intent.succeeded`. A triggered event lacks OpenTree's metadata and is correctly ignored (`ignored_other_app`). Real purchases carry the metadata.
