import { createServer, type Server } from 'node:http';
import type { BrowserContext } from '@playwright/test';

/**
 * A stand-in for Stripe, so buying credits can be tested without Stripe or
 * money. The server finds it through STRIPE_MOCK_URL (test keys only); the
 * browser gets `fakeStripeJs` in place of js.stripe.com.
 */
export const MOCK_PORT = 12111;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;

interface Intent { id: string; object: 'payment_intent'; client_secret: string; amount: number; amount_received: number; currency: string; status: string; livemode: false; metadata: Record<string, string>; latest_charge: { id: string; amount_refunded: number; disputed: boolean } | null }

export function startStripeMock(): Promise<{ intents: Map<string, Intent>; close: () => Promise<void> }> {
  const intents = new Map<string, Intent>();
  const byAttempt = new Map<string, Intent>();
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', MOCK_URL);
      const id = url.pathname.split('/')[3];
      const answer = (status: number, json: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(json)); };
      if (req.method === 'POST' && url.pathname === '/v1/payment_intents') {
        const attempt = String(req.headers['idempotency-key']);
        const form = new URLSearchParams(body);
        const next = `pi_mock_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
        const intent: Intent = byAttempt.get(attempt) ?? {
          id: next, object: 'payment_intent', client_secret: `${next}_secret_mock`, amount: Number(form.get('amount')), amount_received: 0, currency: form.get('currency') ?? '', status: 'requires_payment_method', livemode: false,
          metadata: Object.fromEntries([...form].flatMap(([k, v]) => { const name = /^metadata\[(.+)\]$/.exec(k)?.[1]; return name ? [[name, v]] : []; })), latest_charge: null,
        };
        byAttempt.set(attempt, intent);
        intents.set(intent.id, intent);
        return answer(200, intent);
      }
      const intent = intents.get(id);
      if (url.pathname === '/v1/disputes') return answer(200, { object: 'list', data: [], has_more: false });
      if (!intent) return answer(404, { error: { type: 'invalid_request_error', message: 'No such payment_intent' } });
      if (url.pathname.endsWith('/pay')) Object.assign(intent, { status: 'succeeded', amount_received: intent.amount, latest_charge: { id: `ch_${id}`, amount_refunded: 0, disputed: false } });
      return answer(200, intent);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(MOCK_PORT, '127.0.0.1', () => resolve({ intents, close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }) }));
  });
}

/** Just enough of Stripe.js for the payment form. `window.stripeRedirects` makes it leave the page first, as some banks do. */
const fakeStripeJs = `window.Stripe = Object.assign(() => ({
  elements: () => ({
    create: () => {
      const on = {};
      return {
        on: (name, call) => { on[name] = call; }, off: () => {}, update: () => {}, destroy: () => {}, unmount: () => {},
        mount: (node) => { node.innerHTML = '<label style="display:block;font:14px sans-serif;color:#1e211e">Card number<input aria-label="Card number" value="4242 4242 4242 4242" style="display:block;width:100%;margin-top:6px;padding:12px;border:1px solid #d0ccbd;border-radius:10px;background:#fff;color:#1e211e"></label>'; setTimeout(() => on.ready && on.ready({ elementType: 'payment' }), 0); },
      };
    },
    getElement: () => null, update: () => {}, submit: async () => ({}),
  }),
  createToken: () => {}, createPaymentMethod: () => {}, confirmCardPayment: () => {},
  confirmPayment: async ({ clientSecret, confirmParams }) => {
    if (document.querySelector('[aria-label="Card number"]').value.startsWith('4000')) return { error: { message: 'Your card was declined.' } };
    const id = clientSecret.split('_secret_')[0];
    const paymentIntent = await (await fetch('${MOCK_URL}/v1/payment_intents/' + id + '/pay', { method: 'POST' })).json();
    if (!window.stripeRedirects) return { paymentIntent };
    const back = new URL(confirmParams.return_url);
    back.searchParams.set('payment_intent', id);
    back.searchParams.set('redirect_status', 'succeeded');
    location.assign(back);
    return new Promise(() => {});
  },
}), { version: 3 });`;

export const useFakeStripeJs = (context: BrowserContext) => context.route('https://js.stripe.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: fakeStripeJs }));
