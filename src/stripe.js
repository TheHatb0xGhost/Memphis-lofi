// Stripe test-mode integration for Dewey Phillips Radio.
// Secrets are read from Worker env bindings only.

const SITE_ORIGIN = "https://deweyphillipsradio.com";
const DEFAULT_PORTAL_CONFIG_ID = "bpc_1UqljEJvTZznXWQsvy9CxMs6";
const COOKIE_NAME = "dewey_stripe_session";
const COOKIE_TTL_SECONDS = 60 * 60 * 24 * 7;
const WEBHOOK_TOLERANCE_SECONDS = 60 * 5;
const STRIPE_API = "https://api.stripe.com";
const STRIPE_VERSION = "2026-12-16.endive";

const PRICE_SUPPORT = "price_1UqlizJvTZznXWQsB4tmYFD3";
const PRODUCT_SUPPORT = "prod_VsWmkXlPSXVLhO";
const PRICE_SUPPORTER = "price_1Uqlj2JvTZznXWQsS9spSVqq";
const PRICE_SPONSOR = "price_1Uqlj4JvTZznXWQsR78HKJEY";

const SUPPORT_AMOUNTS = new Set([500, 1000, 2500, 5000]);

const STATUS_RANK = {
  created: 1,
  pending: 1,
  open: 2,
  unpaid: 3,
  processing: 4,
  incomplete: 4,
  past_due: 8,
  paid: 10,
  complete: 10,
  succeeded: 10,
  active: 10,
  trialing: 10,
  attached: 10,
  detached: 11,
  canceled: 12,
  cancelled: 12,
  deleted: 12,
  failed: 12,
  expired: 12,
  incomplete_expired: 12
};

const TERMINAL_STATUSES = new Set([
  "paid",
  "complete",
  "succeeded",
  "canceled",
  "cancelled",
  "deleted",
  "failed",
  "expired",
  "incomplete_expired"
]);

const memoryStore = new Map();

const STRIPE_PATHS = new Set([
  "/support",
  "/support/success",
  "/support/cancel",
  "/api/stripe/checkout",
  "/api/stripe/portal",
  "/api/stripe/webhook"
]);

export function isStripePath(pathname) {
  return STRIPE_PATHS.has(pathname);
}

export async function handleStripeRequest(request, env, ctx) {
  const url = new URL(request.url);
  try {
    if (url.pathname === "/support" && request.method === "GET") {
      return htmlResponse(supportPageHtml());
    }
    if (url.pathname === "/support/success" && request.method === "GET") {
      return await handleSuccess(request, env);
    }
    if (url.pathname === "/support/cancel" && request.method === "GET") {
      return htmlResponse(cancelPageHtml());
    }
    if (url.pathname === "/api/stripe/checkout" && request.method === "POST") {
      return await handleCheckout(request, env);
    }
    if (url.pathname === "/api/stripe/portal" && request.method === "POST") {
      return await handlePortal(request, env);
    }
    if (url.pathname === "/api/stripe/webhook" && request.method === "POST") {
      return await handleWebhook(request, env);
    }
    return new Response("Method Not Allowed", { status: 405 });
  } catch (error) {
    console.error(JSON.stringify({
      message: "stripe route failed",
      path: url.pathname,
      error: error instanceof Error ? error.message : String(error)
    }));
    return new Response("Stripe request failed", { status: 502 });
  }
}

function getStore(env) {
  if (env && env.STRIPE_STATE && typeof env.STRIPE_STATE.get === "function") {
    return {
      async get(key) {
        const value = await env.STRIPE_STATE.get(key);
        return value ? JSON.parse(value) : null;
      },
      async put(key, value) {
        await env.STRIPE_STATE.put(key, JSON.stringify(value));
      }
    };
  }
  return {
    async get(key) {
      return memoryStore.has(key) ? structuredClone(memoryStore.get(key)) : null;
    },
    async put(key, value) {
      memoryStore.set(key, structuredClone(value));
    }
  };
}

function portalConfigId(env) {
  return (env && env.STRIPE_PORTAL_CONFIG_ID) || DEFAULT_PORTAL_CONFIG_ID;
}

function automaticTaxEnabled(env) {
  return String((env && env.STRIPE_AUTOMATIC_TAX) || "false").toLowerCase() === "true";
}

function htmlResponse(html, extraHeaders = {}, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html;charset=UTF-8",
      "cache-control": "no-store",
      ...extraHeaders
    }
  });
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json;charset=UTF-8" }
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function randomLetters(length) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function pageChrome(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { --gold:#d4af37; --hot:#ff4500; --cream:#f5f0e1; --dark:#080811; --panel:#121324; --blue:#1a237e; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { background:var(--dark); color:var(--cream); font-family:Georgia,serif; min-height:100vh; padding:2rem 1rem; }
    .container { max-width:880px; margin:0 auto; }
    .radio-bar { height:4px; width:100%; background:linear-gradient(90deg,var(--gold),var(--hot),var(--blue)); margin-bottom:2rem; border-radius:2px; }
    .freq { font-family:"Courier New",monospace; font-size:0.9rem; color:var(--hot); letter-spacing:0.3em; text-transform:uppercase; text-align:center; }
    h1 { font-size:clamp(2rem,6vw,3.4rem); text-align:center; margin:0.6rem 0; }
    .tagline { text-align:center; color:var(--hot); font-style:italic; margin-bottom:1.5rem; }
    .lede { text-align:center; line-height:1.7; color:rgba(250,243,224,0.85); max-width:680px; margin:0 auto 2rem; }
    .grid { display:grid; gap:1.25rem; }
    @media (min-width: 760px) { .grid.two { grid-template-columns:1fr 1fr; } }
    .panel { background:var(--panel); border:1px solid rgba(250,243,224,0.08); border-radius:14px; padding:1.5rem; }
    .panel.gold { border-top:3px solid var(--gold); }
    .panel.hot { border-top:3px solid var(--hot); }
    h2 { font-size:1.35rem; margin-bottom:0.5rem; }
    p { line-height:1.7; color:rgba(250,243,224,0.82); margin-bottom:1rem; }
    .kicker { font-family:"Courier New",monospace; font-size:0.72rem; letter-spacing:0.22em; text-transform:uppercase; color:var(--hot); margin-bottom:0.5rem; }
    .amounts { display:flex; flex-wrap:wrap; gap:0.6rem; margin:0.8rem 0 1rem; }
    .amounts label { border:1px solid rgba(250,243,224,0.18); border-radius:999px; padding:0.45rem 0.9rem; cursor:pointer; }
    .amounts input { margin-right:0.35rem; }
    button, .button { display:inline-block; background:linear-gradient(135deg,var(--hot),#d83a00); color:#fff; border:none; border-radius:8px; padding:0.75rem 1.1rem; font:inherit; cursor:pointer; text-decoration:none; }
    .muted { color:rgba(250,243,224,0.6); font-size:0.92rem; }
    .links { display:flex; gap:1rem; flex-wrap:wrap; margin-top:1.25rem; }
    .links a { color:var(--gold); }
    .footer { margin-top:2.5rem; text-align:center; font-size:0.85rem; color:rgba(250,243,224,0.45); }
  </style>
</head>
<body>
  <div class="container">
    <div class="radio-bar"></div>
    <div class="freq">WHBQ • Broadcast from Memphis to the World</div>
    ${body}
    <div class="footer">
      <p><strong>Dewey Phillips Radio</strong> • deweyphillipsradio.com</p>
    </div>
    <div class="radio-bar" style="margin-top:2rem;"></div>
  </div>
</body>
</html>`;
}

function supportPageHtml() {
  const supportKey = crypto.randomUUID();
  const supporterKey = crypto.randomUUID();
  const sponsorKey = crypto.randomUUID();
  return pageChrome(
    "Support Dewey Phillips Radio",
    `
    <h1>Keep the Stream Lit</h1>
    <p class="tagline">Red, Hot and Blue listener support</p>
    <p class="lede">Help keep Dewey Phillips Radio on the air. Pay with Cash App Pay, cards, Apple Pay, or Google Pay through Stripe Checkout.</p>
    <div class="grid">
      <section class="panel gold">
        <div class="kicker">One-time</div>
        <h2>Listener Support</h2>
        <p>Send a one-time thank-you in the amount that feels right. The default is $10.</p>
        <form method="POST" action="/api/stripe/checkout">
          <input type="hidden" name="offering" value="support">
          <input type="hidden" name="idempotency_key" value="${escapeHtml(supportKey)}">
          <div class="amounts">
            <label><input type="radio" name="amount" value="500"> $5</label>
            <label><input type="radio" name="amount" value="1000" checked> $10</label>
            <label><input type="radio" name="amount" value="2500"> $25</label>
            <label><input type="radio" name="amount" value="5000"> $50</label>
          </div>
          <button type="submit">Support once</button>
        </form>
      </section>
      <section class="panel hot">
        <div class="kicker">Monthly</div>
        <h2>Red, Hot &amp; Blue Club</h2>
        <p>Monthly Supporter membership for $5/mo. Manage invoices, payment methods, and cancellation from the customer portal.</p>
        <form method="POST" action="/api/stripe/checkout">
          <input type="hidden" name="offering" value="supporter">
          <input type="hidden" name="idempotency_key" value="${escapeHtml(supporterKey)}">
          <button type="submit">Join for $5/mo</button>
        </form>
      </section>
      <section class="panel gold">
        <div class="kicker">Monthly</div>
        <h2>Memphis Local Sponsor</h2>
        <p>Sponsor the broadcast for $50/mo and keep the Memphis night shift running.</p>
        <form method="POST" action="/api/stripe/checkout">
          <input type="hidden" name="offering" value="sponsor">
          <input type="hidden" name="idempotency_key" value="${escapeHtml(sponsorKey)}">
          <button type="submit">Sponsor for $50/mo</button>
        </form>
      </section>
      <section class="panel hot">
        <div class="kicker">Membership</div>
        <h2>Manage Membership</h2>
        <p>Already a supporter? Open the Stripe customer portal to review invoice history, update a payment method, or cancel at period end.</p>
        <form method="POST" action="/api/stripe/portal">
          <button type="submit">Manage Membership</button>
        </form>
        <p class="muted">Portal access uses a signed session cookie issued after a verified Checkout Session.</p>
      </section>
    </div>
    <div class="links">
      <a href="/">Back to the live stream</a>
    </div>`
  );
}

function cancelPageHtml() {
  return pageChrome(
    "Checkout canceled",
    `
    <h1>Checkout canceled</h1>
    <p class="tagline">No charge was made</p>
    <p class="lede">You can return to listener support whenever you are ready, or head back to the live stream.</p>
    <div class="links" style="justify-content:center;">
      <a href="/support">Back to support</a>
      <a href="/">Back to the radio</a>
    </div>`
  );
}

function successPageHtml({ session, recordedStatus }) {
  const status = escapeHtml(session.status || "unknown");
  const paymentStatus = escapeHtml(session.payment_status || "unknown");
  const recorded = escapeHtml(recordedStatus || "pending");
  return pageChrome(
    "Thank you",
    `
    <h1>Thank you</h1>
    <p class="tagline">Dewey Phillips Radio</p>
    <section class="panel gold">
      <div class="kicker">Checkout Session</div>
      <h2>Payment status</h2>
      <p>Status: ${status}</p>
      <p>Payment status: ${paymentStatus}</p>
      <p>Recorded status: ${recorded}</p>
      <p class="muted">This page reads the live Checkout Session from Stripe. Fulfillment is confirmed by webhooks.</p>
    </section>
    <div class="links">
      <a href="/support">Manage support options</a>
      <a href="/">Back to the radio</a>
    </div>`
  );
}

async function parseCheckoutInput(request) {
  const contentType = request.headers.get("content-type") || "";
  const wantsJson = contentType.includes("application/json") || (request.headers.get("accept") || "").includes("application/json");
  let offering = "";
  let amount = 1000;
  let idempotencyKey = request.headers.get("Idempotency-Key") || "";

  if (contentType.includes("application/json")) {
    const body = await request.json();
    offering = String(body.offering || "");
    if (body.amount != null) amount = Number(body.amount);
    if (body.idempotency_key) idempotencyKey = String(body.idempotency_key);
  } else {
    const form = await request.formData();
    offering = String(form.get("offering") || "");
    if (form.get("amount") != null) amount = Number(form.get("amount"));
    if (form.get("idempotency_key")) idempotencyKey = String(form.get("idempotency_key"));
  }

  if (!idempotencyKey) idempotencyKey = crypto.randomUUID();
  return { offering, amount, idempotencyKey, wantsJson };
}

function resolveOffering(offering, amount) {
  if (offering === "support") {
    const cents = SUPPORT_AMOUNTS.has(amount) ? amount : 1000;
    return {
      offering,
      mode: "payment",
      amount: cents,
      priceId: cents === 1000 ? PRICE_SUPPORT : null,
      productId: PRODUCT_SUPPORT
    };
  }
  if (offering === "supporter") {
    return { offering, mode: "subscription", amount: 500, priceId: PRICE_SUPPORTER };
  }
  if (offering === "sponsor") {
    return { offering, mode: "subscription", amount: 5000, priceId: PRICE_SPONSOR };
  }
  return null;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function timingSafeEqualText(left, right) {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(left))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(right)))
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(leftHash, rightHash);
  }
  const leftBytes = new Uint8Array(leftHash);
  const rightBytes = new Uint8Array(rightHash);
  let diff = 0;
  for (let i = 0; i < leftBytes.length; i++) {
    diff |= leftBytes[i] ^ rightBytes[i];
  }
  return diff === 0;
}

function encodeBase64Url(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function signSessionCookie(env, customerId) {
  const payload = encodeBase64Url(JSON.stringify({
    cid: customerId,
    exp: Math.floor(Date.now() / 1000) + COOKIE_TTL_SECONDS
  }));
  const signature = await hmacHex(env.STRIPE_SESSION_SECRET, payload);
  return `${payload}.${signature}`;
}

async function readSessionCookie(request, env) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const parts = cookieHeader.split(";").map((part) => part.trim());
  const match = parts.find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!match) return null;
  const token = match.slice(COOKIE_NAME.length + 1);
  const splitAt = token.lastIndexOf(".");
  if (splitAt <= 0) return null;
  const payload = token.slice(0, splitAt);
  const signature = token.slice(splitAt + 1);
  const expected = await hmacHex(env.STRIPE_SESSION_SECRET, payload);
  const valid = await timingSafeEqualText(signature, expected);
  if (!valid) return null;
  try {
    const data = JSON.parse(decodeBase64Url(payload));
    if (!data || !data.cid || !data.exp) return null;
    if (Number(data.exp) < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

function cookieHeader(value) {
  return `${COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${COOKIE_TTL_SECONDS}`;
}

async function stripeRequest(env, method, path, params, idempotencyKey) {
  const headers = {
    Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
    "Stripe-Version": STRIPE_VERSION
  };
  let url = `${STRIPE_API}${path}`;
  const init = { method, headers };
  if (method === "GET") {
    if (params && [...params.keys()].length) {
      url += `?${params.toString()}`;
    }
  } else {
    headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = params ? params.toString() : "";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  }
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) {
    const message = data && data.error && data.error.message ? data.error.message : `Stripe ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

function checkoutResultResponse(result, wantsJson) {
  if (wantsJson) {
    return jsonResponse({ id: result.id, url: result.url });
  }
  return new Response(null, {
    status: 303,
    headers: { Location: result.url }
  });
}

async function handleCheckout(request, env) {
  const input = await parseCheckoutInput(request);
  const selected = resolveOffering(input.offering, input.amount);
  if (!selected) {
    return jsonResponse({ error: "Unknown offering" }, 400);
  }

  const store = getStore(env);
  const opKey = `op:${input.idempotencyKey}`;
  const existing = await store.get(opKey);
  if (existing && existing.status === "completed" && existing.url && existing.id) {
    return checkoutResultResponse(existing, input.wantsJson);
  }

  const localRef = existing?.localRef || crypto.randomUUID();
  const stripeIdempotencyKey = existing?.stripeIdempotencyKey || `dewey_checkout_${await sha256Hex(input.idempotencyKey)}`;
  const pending = {
    status: "pending",
    localRef,
    stripeIdempotencyKey,
    offering: selected.offering,
    amount: selected.amount,
    mode: selected.mode,
    createdAt: Date.now()
  };
  await store.put(opKey, pending);
  await store.put(`ref:${localRef}`, { localRef, opKey, status: "pending", expectedAmount: selected.amount });

  const params = new URLSearchParams();
  params.set("mode", selected.mode);
  params.set("success_url", `${SITE_ORIGIN}/support/success?session_id={CHECKOUT_SESSION_ID}`);
  params.set("cancel_url", `${SITE_ORIGIN}/support/cancel`);
  params.set("client_reference_id", localRef);
  params.set("metadata[local_ref]", localRef);
  params.set("metadata[offering]", selected.offering);
  params.set("metadata[expected_amount]", String(selected.amount));
  params.set("integration_identifier", `dewey_radio_support_${randomLetters(8)}`);
  params.set("line_items[0][quantity]", "1");
  if (selected.priceId) {
    params.set("line_items[0][price]", selected.priceId);
  } else {
    params.set("line_items[0][price_data][currency]", "usd");
    params.set("line_items[0][price_data][product]", selected.productId);
    params.set("line_items[0][price_data][unit_amount]", String(selected.amount));
  }
  if (selected.mode === "payment") {
    params.set("customer_creation", "always");
    params.set("submit_type", "donate");
  } else {
    params.set("subscription_data[metadata][local_ref]", localRef);
    params.set("subscription_data[metadata][offering]", selected.offering);
    params.set("subscription_data[metadata][expected_amount]", String(selected.amount));
  }
  if (automaticTaxEnabled(env)) {
    params.set("automatic_tax[enabled]", "true");
  }

  const session = await stripeRequest(env, "POST", "/v1/checkout/sessions", params, stripeIdempotencyKey);
  const record = {
    sessionId: session.id,
    localRef,
    offering: selected.offering,
    expectedAmount: selected.amount,
    mode: selected.mode,
    status: session.status || "open",
    paymentStatus: session.payment_status || "unpaid",
    customerId: session.customer || null,
    lastEventCreated: 0,
    version: 1
  };
  await store.put(`cs:${session.id}`, record);
  await store.put(`ref:${localRef}`, { ...record, opKey });
  const completed = {
    status: "completed",
    id: session.id,
    url: session.url,
    localRef,
    stripeIdempotencyKey
  };
  await store.put(opKey, completed);
  return checkoutResultResponse(completed, input.wantsJson);
}

async function handleSuccess(request, env) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  if (!sessionId) {
    return htmlResponse(pageChrome("Missing session", `<h1>Missing Checkout Session</h1><p class="lede">Return to <a href="/support">support</a> to try again.</p>`), {}, 400);
  }

  const session = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
  const store = getStore(env);
  const local = await store.get(`cs:${session.id}`);
  const recordedStatus = local?.paymentStatus === "paid" || local?.status === "paid" || local?.status === "complete"
    ? "paid"
    : (local?.status || session.status || "pending");

  const headers = {};
  if (session.customer) {
    headers["set-cookie"] = cookieHeader(await signSessionCookie(env, session.customer));
    if (local) {
      local.customerId = session.customer;
      await store.put(`cs:${session.id}`, local);
      await store.put(`cust:${session.customer}`, {
        customerId: session.customer,
        sessionId: session.id,
        status: local.status,
        paymentStatus: local.paymentStatus
      });
    }
  }

  return htmlResponse(successPageHtml({ session, recordedStatus }), headers);
}

async function handlePortal(request, env) {
  const session = await readSessionCookie(request, env);
  if (!session) {
    return new Response("Unauthorized", { status: 401 });
  }
  const params = new URLSearchParams();
  params.set("customer", session.cid);
  params.set("return_url", `${SITE_ORIGIN}/support`);
  params.set("configuration", portalConfigId(env));
  const portalSession = await stripeRequest(env, "POST", "/v1/billing_portal/sessions", params);
  return new Response(null, {
    status: 303,
    headers: { Location: portalSession.url }
  });
}

function parseStripeSignatureHeader(header) {
  const parsed = { timestamp: null, signatures: [] };
  if (!header) return parsed;
  for (const item of header.split(",")) {
    const idx = item.indexOf("=");
    if (idx === -1) continue;
    const key = item.slice(0, idx).trim();
    const value = item.slice(idx + 1).trim();
    if (key === "t") parsed.timestamp = value;
    if (key === "v1") parsed.signatures.push(value);
  }
  return parsed;
}

async function verifyStripeSignature(rawBody, header, secret) {
  const parsed = parseStripeSignatureHeader(header);
  if (!parsed.timestamp || parsed.signatures.length === 0) return false;
  const timestamp = Number(parsed.timestamp);
  if (!Number.isFinite(timestamp)) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
  if (age > WEBHOOK_TOLERANCE_SECONDS) return false;
  const expected = await hmacHex(secret, `${parsed.timestamp}.${rawBody}`);
  for (const candidate of parsed.signatures) {
    if (await timingSafeEqualText(candidate, expected)) return true;
  }
  return false;
}

function rankOf(status) {
  return STATUS_RANK[status] || 0;
}

function deriveCheckoutStatus(session) {
  if (session.payment_status === "paid") return "paid";
  if (session.status === "complete" && session.payment_status === "unpaid") return "unpaid";
  return session.status || session.payment_status || "open";
}

async function findLocalRecord(store, { sessionId, localRef, customerId, subscriptionId }) {
  if (sessionId) {
    const bySession = await store.get(`cs:${sessionId}`);
    if (bySession) return { key: `cs:${sessionId}`, record: bySession };
  }
  if (localRef) {
    const byRef = await store.get(`ref:${localRef}`);
    if (byRef && byRef.sessionId) {
      const record = await store.get(`cs:${byRef.sessionId}`);
      if (record) return { key: `cs:${byRef.sessionId}`, record };
    }
  }
  if (subscriptionId) {
    const bySub = await store.get(`sub:${subscriptionId}`);
    if (bySub && bySub.sessionId) {
      const record = await store.get(`cs:${bySub.sessionId}`);
      if (record) return { key: `cs:${bySub.sessionId}`, record };
    }
  }
  if (customerId) {
    const byCust = await store.get(`cust:${customerId}`);
    if (byCust && byCust.sessionId) {
      const record = await store.get(`cs:${byCust.sessionId}`);
      if (record) return { key: `cs:${byCust.sessionId}`, record };
    }
  }
  return null;
}

async function applyStatusTransition(store, found, nextStatus, eventCreated, extras = {}) {
  const current = found.record;
  const currentRank = rankOf(current.paymentStatus === "paid" ? "paid" : current.status);
  const nextRank = rankOf(nextStatus);
  const olderEvent = Number(eventCreated) > 0 && Number(current.lastEventCreated) > 0 && Number(eventCreated) < Number(current.lastEventCreated);
  const wouldRegress = nextRank < currentRank;
  const terminalLocked = TERMINAL_STATUSES.has(current.paymentStatus === "paid" ? "paid" : current.status) && wouldRegress;

  if (olderEvent && (wouldRegress || nextRank <= currentRank)) {
    return current;
  }
  if (wouldRegress || terminalLocked) {
    return current;
  }

  const updated = {
    ...current,
    ...extras,
    status: nextStatus,
    paymentStatus: extras.paymentStatus || current.paymentStatus,
    lastEventCreated: Math.max(Number(current.lastEventCreated) || 0, Number(eventCreated) || 0),
    version: (Number(current.version) || 1) + 1
  };
  await store.put(found.key, updated);
  if (updated.localRef) await store.put(`ref:${updated.localRef}`, updated);
  if (updated.customerId) {
    await store.put(`cust:${updated.customerId}`, {
      customerId: updated.customerId,
      sessionId: updated.sessionId,
      status: updated.status,
      paymentStatus: updated.paymentStatus
    });
  }
  if (updated.subscriptionId) {
    await store.put(`sub:${updated.subscriptionId}`, {
      subscriptionId: updated.subscriptionId,
      sessionId: updated.sessionId,
      customerId: updated.customerId
    });
  }
  return updated;
}

async function handleWebhook(request, env) {
  const rawBody = await request.text();
  const signature = request.headers.get("Stripe-Signature") || "";
  const verified = await verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  if (!verified) {
    return new Response("Invalid signature", { status: 400 });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid payload", { status: 400 });
  }

  const store = getStore(env);
  const processed = await store.get(`evt:${event.id}`);
  if (processed) {
    return new Response("OK", { status: 200 });
  }

  const objectId = event?.data?.object?.id;
  if (!objectId) {
    return new Response("Missing object id", { status: 400 });
  }

  let live;
  if (event.type.startsWith("checkout.session.")) {
    live = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(objectId)}`);
    const localRef = live.client_reference_id || live.metadata?.local_ref;
    const found = await findLocalRecord(store, {
      sessionId: live.id,
      localRef,
      customerId: live.customer
    });
    if (!found) {
      return new Response("Local record not ready", { status: 503 });
    }
    if (localRef && found.record.localRef && localRef !== found.record.localRef) {
      return new Response("Reference mismatch", { status: 400 });
    }
    if (live.metadata?.local_ref && found.record.localRef && live.metadata.local_ref !== found.record.localRef) {
      return new Response("Reference mismatch", { status: 400 });
    }
    if (Number(live.amount_total) !== Number(found.record.expectedAmount)) {
      return new Response("Amount mismatch", { status: 400 });
    }
    if (live.metadata?.expected_amount && Number(live.metadata.expected_amount) !== Number(found.record.expectedAmount)) {
      return new Response("Amount mismatch", { status: 400 });
    }

    let nextStatus = deriveCheckoutStatus(live);
    if (event.type === "checkout.session.async_payment_failed") nextStatus = "failed";
    if (event.type === "checkout.session.async_payment_succeeded") nextStatus = "paid";

    await applyStatusTransition(store, found, nextStatus, event.created, {
      paymentStatus: live.payment_status || found.record.paymentStatus,
      customerId: live.customer || found.record.customerId,
      subscriptionId: live.subscription || found.record.subscriptionId
    });
  } else if (event.type.startsWith("customer.subscription.")) {
    live = await stripeRequest(env, "GET", `/v1/subscriptions/${encodeURIComponent(objectId)}`);
    const localRef = live.metadata?.local_ref;
    const found = await findLocalRecord(store, {
      localRef,
      customerId: typeof live.customer === "string" ? live.customer : live.customer?.id,
      subscriptionId: live.id
    });
    if (!found) {
      return new Response("Local record not ready", { status: 503 });
    }
    const amount = live.items?.data?.[0]?.price?.unit_amount;
    if (amount != null && Number(amount) !== Number(found.record.expectedAmount) && found.record.mode === "subscription") {
      return new Response("Amount mismatch", { status: 400 });
    }
    const nextStatus = event.type === "customer.subscription.deleted" ? "canceled" : (live.status || "active");
    await applyStatusTransition(store, found, nextStatus, event.created, {
      customerId: typeof live.customer === "string" ? live.customer : found.record.customerId,
      subscriptionId: live.id
    });
  } else if (event.type.startsWith("invoice.")) {
    live = await stripeRequest(env, "GET", `/v1/invoices/${encodeURIComponent(objectId)}`);
    const customerId = typeof live.customer === "string" ? live.customer : live.customer?.id;
    const subscriptionId = typeof live.subscription === "string" ? live.subscription : live.subscription?.id;
    const found = await findLocalRecord(store, { customerId, subscriptionId, localRef: live.metadata?.local_ref });
    if (!found) {
      return new Response("Local record not ready", { status: 503 });
    }
    const nextStatus = event.type === "invoice.payment_failed" ? "past_due" : "paid";
    await applyStatusTransition(store, found, nextStatus, event.created, {
      customerId: customerId || found.record.customerId,
      subscriptionId: subscriptionId || found.record.subscriptionId
    });
  } else if (event.type.startsWith("payment_method.")) {
    live = await stripeRequest(env, "GET", `/v1/payment_methods/${encodeURIComponent(objectId)}`);
    const customerId = typeof live.customer === "string" ? live.customer : live.customer?.id;
    if (!customerId && event.type === "payment_method.detached") {
      await store.put(`evt:${event.id}`, { id: event.id, processedAt: Date.now() });
      return new Response("OK", { status: 200 });
    }
    const found = await findLocalRecord(store, { customerId });
    if (!found) {
      return new Response("Local record not ready", { status: 503 });
    }
    await applyStatusTransition(store, found, found.record.status, event.created, {
      paymentMethodId: live.id,
      paymentMethodState: event.type === "payment_method.detached" ? "detached" : "attached"
    });
  }

  await store.put(`evt:${event.id}`, { id: event.id, type: event.type, processedAt: Date.now() });
  return new Response("OK", { status: 200 });
}
