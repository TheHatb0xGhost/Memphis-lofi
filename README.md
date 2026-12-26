# Memphis-lofi

Backup of the live Cloudflare Worker `lofi-dewey-radio`, which serves [deweyphillipsradio.com](https://deweyphillipsradio.com): the web player for the Dewey Phillips "Red, Hot & Blue" Memphis lo-fi stream.

This snapshot was pulled directly from the live Worker on December 25, 2026 (live version 16, deployed December 25, 2026 at 10:19 PM ET). Stripe test-mode routes were added later on top of that backup.

## Layout

| File | Purpose |
| --- | --- |
| `src/worker.js` | Worker entry point (ES module `export default { fetch }`). Existing radio, stream, and TwiML routes stay in `handleRequest`. |
| `src/stripe.js` | Stripe Checkout, success/cancel pages, Customer Portal, and webhook handling using Workers `fetch` and `crypto.subtle`. |
| `wrangler.toml` | Wrangler config: name, entry point, compatibility date, domains, route, and non-secret Stripe vars. |
| `tests/stripe.test.mjs` | Node tests for existing routes and the Stripe integration, with mocked Stripe `fetch`. |
| `package.json` | `"type": "module"` and `npm test`. |

## Domains and routes

| Hostname | How it is attached |
| --- | --- |
| `deweyphillipsradio.com` | Custom domain |
| `www.deweyphillipsradio.com` | Custom domain |
| `lofi.deweyphillipsradio.com/*` | Worker route (stopgap, see below) |

Routing is by path only, so every hostname above serves the same paths.

## Paths

| Path | Method | Response |
| --- | --- | --- |
| `/`, `/index.html` | GET | The HTML player page (cached for 60 seconds) |
| `/stream` | GET | HTTP 302 redirect to the GCS file of the track that is current in the synced clock |
| `/live` | GET | Same as `/stream` |
| `/api/now-playing` | GET | JSON: status, station label, now playing (title, artist, elapsed seconds, duration, stream URL), next up, and the request-line number. CORS open, no cache |
| `/twiml/bmode` | GET, POST | TwiML for the voicemail path: plays `/audio/bm-greeting.mp3`, records up to 120 seconds, and sends the recording status to `/twiml/recording-notification` |
| `/twiml/recording-notification` | POST | Returns `OK`. If the recording status is `completed` and the optional `TG_BOT_TOKEN` and `TG_CHAT_ID` secrets are set, it posts a Telegram alert. Those secrets are not set on the live Worker, so no alert is sent |
| `/support` | GET | Listener support page: one-time $5/$10/$25/$50, Monthly Supporter $5/mo, Monthly Local Sponsor $50/mo, and Manage Membership |
| `/support/success` | GET | Retrieves the live Checkout Session from Stripe and issues a signed portal cookie |
| `/support/cancel` | GET | Friendly cancel page linking back to `/support` and `/` |
| `/api/stripe/checkout` | POST | Creates a Stripe-hosted Checkout Session and redirects with HTTP 303, or returns JSON `{ id, url }` |
| `/api/stripe/portal` | POST | Creates a Customer Portal session from the signed cookie and redirects with HTTP 303 |
| `/api/stripe/webhook` | POST | Verifies `Stripe-Signature` and records Checkout, subscription, invoice, and payment-method events |
| anything else | any | HTTP 404 `Not Found` |

Known issue: `/audio/bm-greeting.mp3` is not served by this Worker, so the greeting referenced by `/twiml/bmode` returns 404.

## Playlist

The Worker holds an 18-track playlist of files in the public Google Cloud Storage bucket path `memphis-media-hub-assets/lofi-radio`. Playback is clock-synced: the current track and seek position come from the Unix time modulo the total length of one full cycle, so every listener hears the same point in the rotation. When a track ends, the player moves to the next one in the list.

## lofi.deweyphillipsradio.com stopgap

`lofi.deweyphillipsradio.com` used to point at a Cloudflare Tunnel that returned HTTP 530. As a stopgap, the Worker route `lofi.deweyphillipsradio.com/*` sends that hostname to this Worker, so `/stream` and `/live` redirect to the current track and `/` serves the player. The old tunnel DNS record was left in place. When Route A (AzuraCast on a VPS, then YouTube Live) launches, remove this route and repoint the DNS record.

## Stripe test-mode setup

This branch is wired for Stripe **test mode** on the Mad Nom2d sandbox. Do not put secret keys, webhook signing secrets, or session secrets in source, docs, or `wrangler.toml`.

### Secrets

```bash
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler secret put STRIPE_SESSION_SECRET
```

Optional Telegram secrets, only if `/twiml/recording-notification` alerts are wanted:

```bash
npx wrangler secret put TG_BOT_TOKEN
npx wrangler secret put TG_CHAT_ID
```

### Optional KV namespace

Checkout idempotency, webhook dedupe, and payment-state records use the `STRIPE_STATE` KV binding when it is present. Local tests fall back to memory.

```bash
npx wrangler kv namespace create STRIPE_STATE
```

Paste the returned namespace id into `wrangler.toml` under `binding = "STRIPE_STATE"`.

### Dashboard: Cash App Pay, Link, and webhooks

1. In the Stripe Dashboard test-mode payment methods settings, enable Cards, Link, Cash App Pay, Apple Pay, and Google Pay. Checkout leaves `payment_method_types` unset so Stripe can serve those methods dynamically.
2. Create a webhook endpoint at `https://deweyphillipsradio.com/api/stripe/webhook`.
3. Subscribe to: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `payment_method.attached`, `payment_method.detached`.
4. Store the endpoint signing secret with `npx wrangler secret put STRIPE_WEBHOOK_SECRET`.
5. Keep the Customer Portal configuration `bpc_1UqljEJvTZznXWQsvy9CxMs6` (invoice history, payment method update, cancel at period end, return URL `https://deweyphillipsradio.com/support`).
6. Leave `STRIPE_AUTOMATIC_TAX` at `"false"` until tax registrations exist. Use Dashboard Tax threshold monitoring in the meantime.

If you will charge US or EU customers, review Stripe Tax before turning automatic tax on. See [Collect taxes for recurring payments](https://docs.stripe.com/billing/taxes/collect-taxes.md).

### Tests

```bash
npm test
```

## Deploy

Deploying changes the live site. Get Mark's approval before running it. This Stripe branch should be reviewed before any production deploy.

```bash
npm install -g wrangler   # or use: npx wrangler
npx wrangler login
npx wrangler deploy
```

No secrets, tokens, or account IDs are stored in this repository.
