import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const ORIGIN = "https://deweyphillipsradio.com";
const MOCK_SECRET_KEY = "sk_test_mock_not_a_real_key";
const MOCK_WEBHOOK_SECRET = "whsec_mock_not_a_real_secret";
const MOCK_SESSION_SECRET = "session_mock_not_a_real_secret";
const PORTAL_CONFIG_ID = "bpc_1UqljEJvTZznXWQsvy9CxMs6";

const PRICE_SUPPORT = "price_1UqlizJvTZznXWQsB4tmYFD3";
const PRICE_SUPPORTER = "price_1Uqlj2JvTZznXWQsS9spSVqq";
const PRICE_SPONSOR = "price_1Uqlj4JvTZznXWQsR78HKJEY";
const PRODUCT_SUPPORT = "prod_VsWmkXlPSXVLhO";

const originalFetch = globalThis.fetch;

function env(overrides = {}) {
  return {
    STRIPE_SECRET_KEY: MOCK_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: MOCK_WEBHOOK_SECRET,
    STRIPE_SESSION_SECRET: MOCK_SESSION_SECRET,
    STRIPE_PORTAL_CONFIG_ID: PORTAL_CONFIG_ID,
    STRIPE_AUTOMATIC_TAX: "false",
    ...overrides
  };
}

function request(path, init = {}) {
  return new Request(`${ORIGIN}${path}`, init);
}

async function dispatch(path, init = {}, workerEnv = env()) {
  return worker.fetch(request(path, init), workerEnv, {
    waitUntil() {},
    passThroughOnException() {}
  });
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function parseFormBody(body) {
  if (!body) return new URLSearchParams();
  if (typeof body === "string") return new URLSearchParams(body);
  if (body instanceof URLSearchParams) return body;
  return new URLSearchParams(String(body));
}

function createStripeMock(options = {}) {
  const state = {
    checkoutCreates: [],
    portalCreates: [],
    retrieved: [],
    sessions: new Map(),
    subscriptions: new Map(),
    invoices: new Map(),
    paymentMethods: new Map(),
    nextSession: 1
  };

  async function mockFetch(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || (typeof input !== "string" && input.method) || "GET").toUpperCase();
    const headers = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined));

    if (url.hostname !== "api.stripe.com") {
      throw new Error(`Unexpected fetch to ${url.href}`);
    }

    const auth = headers.get("Authorization") || "";
    assert.equal(auth, `Bearer ${MOCK_SECRET_KEY}`);

    if (method === "POST" && url.pathname === "/v1/checkout/sessions") {
      const params = parseFormBody(init.body);
      const record = {
        params,
        idempotencyKey: headers.get("Idempotency-Key"),
        authorization: auth
      };
      state.checkoutCreates.push(record);

      if (typeof options.onCheckoutCreate === "function") {
        const custom = await options.onCheckoutCreate(record, state);
        if (custom) return custom;
      }

      const id = `cs_test_mock_${state.nextSession++}`;
      const amount = Number(
        params.get("line_items[0][price_data][unit_amount]") ||
          options.defaultAmount ||
          (params.get("mode") === "subscription"
            ? params.get("line_items[0][price]") === PRICE_SPONSOR
              ? 5000
              : 500
            : 1000)
      );
      const session = {
        id,
        object: "checkout.session",
        url: `https://checkout.stripe.com/c/pay/${id}`,
        mode: params.get("mode"),
        status: "open",
        payment_status: "unpaid",
        amount_total: amount,
        currency: "usd",
        customer: null,
        client_reference_id: params.get("client_reference_id"),
        metadata: {
          local_ref: params.get("metadata[local_ref]") || "",
          offering: params.get("metadata[offering]") || "",
          expected_amount: params.get("metadata[expected_amount]") || String(amount)
        },
        payment_method_types: params.getAll("payment_method_types[]")
      };
      state.sessions.set(id, session);
      return jsonResponse(session);
    }

    if (method === "GET" && url.pathname.startsWith("/v1/checkout/sessions/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/checkout/sessions/".length));
      state.retrieved.push({ type: "checkout.session", id });
      const session = state.sessions.get(id) || options.sessions?.[id];
      if (!session) return jsonResponse({ error: { message: "No such checkout.session" } }, 404);
      return jsonResponse(session);
    }

    if (method === "POST" && url.pathname === "/v1/billing_portal/sessions") {
      const params = parseFormBody(init.body);
      state.portalCreates.push({ params, headers });
      return jsonResponse({
        id: "bps_test_mock",
        object: "billing_portal.session",
        url: "https://billing.stripe.com/p/session/test_mock_portal",
        customer: params.get("customer"),
        return_url: params.get("return_url"),
        configuration: params.get("configuration")
      });
    }

    if (method === "GET" && url.pathname.startsWith("/v1/subscriptions/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/subscriptions/".length));
      state.retrieved.push({ type: "subscription", id });
      const subscription = state.subscriptions.get(id) || options.subscriptions?.[id];
      if (!subscription) return jsonResponse({ error: { message: "No such subscription" } }, 404);
      return jsonResponse(subscription);
    }

    if (method === "GET" && url.pathname.startsWith("/v1/invoices/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/invoices/".length));
      state.retrieved.push({ type: "invoice", id });
      const invoice = state.invoices.get(id) || options.invoices?.[id];
      if (!invoice) return jsonResponse({ error: { message: "No such invoice" } }, 404);
      return jsonResponse(invoice);
    }

    if (method === "GET" && url.pathname.startsWith("/v1/payment_methods/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/payment_methods/".length));
      state.retrieved.push({ type: "payment_method", id });
      const paymentMethod = state.paymentMethods.get(id) || options.paymentMethods?.[id];
      if (!paymentMethod) return jsonResponse({ error: { message: "No such payment_method" } }, 404);
      return jsonResponse(paymentMethod);
    }

    if (method === "GET" && url.pathname.startsWith("/v1/events/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/events/".length));
      state.retrieved.push({ type: "event", id });
      return jsonResponse(options.events?.[id] || { id, object: "event" });
    }

    throw new Error(`Unhandled Stripe mock ${method} ${url.pathname}`);
  }

  return { state, mockFetch };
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

async function signedWebhook(event, { secret = MOCK_WEBHOOK_SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const payload = JSON.stringify(event);
  const signature = await hmacHex(secret, `${timestamp}.${payload}`);
  return {
    payload,
    headers: {
      "content-type": "application/json",
      "Stripe-Signature": `t=${timestamp},v1=${signature}`
    }
  };
}

function cookieFrom(response) {
  const header = response.headers.get("set-cookie") || "";
  const match = header.match(/^([^=]+)=([^;]+)/);
  return match ? `${match[1]}=${match[2]}` : "";
}

beforeEach(() => {
  globalThis.fetch = async () => {
    throw new Error("fetch mock was not installed");
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("existing Worker routes", () => {
  it("keeps existing Worker routes unchanged", async () => {
    const home = await dispatch("/");
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type") || "", /text\/html/);
    const homeHtml = await home.text();
    assert.match(homeHtml, /Dewey Phillips/);
    assert.match(homeHtml, /Red, Hot and Blue/);

    const index = await dispatch("/index.html");
    assert.equal(index.status, 200);
    assert.match(await index.text(), /Dewey Phillips/);

    const stream = await dispatch("/stream");
    assert.equal(stream.status, 302);
    assert.match(stream.headers.get("location") || "", /storage\.googleapis\.com\/memphis-media-hub-assets\/lofi-radio/);

    const live = await dispatch("/live");
    assert.equal(live.status, 302);
    assert.match(live.headers.get("location") || "", /storage\.googleapis\.com\/memphis-media-hub-assets\/lofi-radio/);

    const nowPlaying = await dispatch("/api/now-playing");
    assert.equal(nowPlaying.status, 200);
    assert.match(nowPlaying.headers.get("content-type") || "", /application\/json/);
    const nowPlayingBody = await nowPlaying.json();
    assert.equal(nowPlayingBody.status, "live");
    assert.equal(nowPlayingBody.station, "WHBQ — Red, Hot and Blue");
    assert.ok(nowPlayingBody.now_playing?.title);
    assert.ok(nowPlayingBody.next_up?.title);

    const bmodeGet = await dispatch("/twiml/bmode");
    assert.equal(bmodeGet.status, 200);
    assert.match(bmodeGet.headers.get("content-type") || "", /text\/xml/);
    const twiml = await bmodeGet.text();
    assert.match(twiml, /<Play>/);
    assert.match(twiml, /\/twiml\/recording-notification/);

    const bmodePost = await dispatch("/twiml/bmode", { method: "POST" });
    assert.equal(bmodePost.status, 200);

    const recording = await dispatch("/twiml/recording-notification", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "CallSid=CAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx&RecordingStatus=completed&RecordingDuration=12"
    });
    assert.equal(recording.status, 200);
    assert.equal(await recording.text(), "OK");

    const missing = await dispatch("/this-route-does-not-exist");
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), "Not Found");
  });
});

describe("support page", () => {
  it("serves support content without restricted copy", async () => {
    const response = await dispatch("/support");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /text\/html/);
    const html = await response.text();

    assert.match(html, /Listener Support|one-time/i);
    assert.match(html, /\$5/);
    assert.match(html, /\$10/);
    assert.match(html, /\$25/);
    assert.match(html, /\$50/);
    assert.match(html, /Monthly Supporter|Red, Hot &(amp; )?Blue Club/i);
    assert.match(html, /\$5\/mo|\$5 per month/i);
    assert.match(html, /Local Sponsor|Memphis Local Sponsor/i);
    assert.match(html, /\$50\/mo|\$50 per month/i);
    assert.match(html, /Manage Membership/i);
    assert.match(html, /\/api\/stripe\/portal/);
    assert.match(html, /Cash App Pay/);
    assert.match(html, /Apple Pay/);
    assert.match(html, /Google Pay/);
    assert.match(html, /cards?/i);
    assert.match(html, /deweyphillipsradio\.com|Dewey Phillips/i);

    assert.doesNotMatch(html, /tel:/i);
    assert.doesNotMatch(html, /\(\d{3}\)\s*\d{3}-\d{4}/);
    assert.doesNotMatch(html, /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/);
    assert.doesNotMatch(html, /Pirate Store/i);
    assert.doesNotMatch(html, /pirate/i);
  });
});

describe("checkout", () => {
  it("creates one-time Checkout, reuses the idempotency key on retry, and replays a completed operation", async () => {
    let failOnce = true;
    const mock = createStripeMock({
      defaultAmount: 1000,
      async onCheckoutCreate() {
        if (failOnce) {
          failOnce = false;
          throw new Error("temporary stripe outage");
        }
        return null;
      }
    });
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();

    const body = new URLSearchParams({
      offering: "support",
      amount: "1000",
      idempotency_key: "client-support-1000"
    });

    const first = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body
      },
      workerEnv
    );
    assert.equal(first.status, 502);

    const retry = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body
      },
      workerEnv
    );
    assert.equal(retry.status, 303);
    const location = retry.headers.get("location");
    assert.match(location || "", /^https:\/\/checkout\.stripe\.com\//);
    assert.equal(mock.state.checkoutCreates.length, 2);
    assert.equal(mock.state.checkoutCreates[0].idempotencyKey, mock.state.checkoutCreates[1].idempotencyKey);
    assert.ok(mock.state.checkoutCreates[1].idempotencyKey);
    assert.equal(mock.state.checkoutCreates[1].params.get("mode"), "payment");
    assert.equal(mock.state.checkoutCreates[1].params.get("payment_method_types[0]"), null);
    assert.equal(mock.state.checkoutCreates[1].params.get("payment_method_types[]"), null);
    const usedPrice = mock.state.checkoutCreates[1].params.get("line_items[0][price]");
    const usedProduct = mock.state.checkoutCreates[1].params.get("line_items[0][price_data][product]");
    assert.ok(usedPrice === PRICE_SUPPORT || usedProduct === PRODUCT_SUPPORT);

    const replay = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body
      },
      workerEnv
    );
    assert.equal(replay.status, 303);
    assert.equal(replay.headers.get("location"), location);
    assert.equal(mock.state.checkoutCreates.length, 2);

    const jsonCheckout = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          offering: "support",
          amount: 2500,
          idempotency_key: "client-support-2500"
        })
      },
      workerEnv
    );
    assert.equal(jsonCheckout.status, 200);
    const jsonBody = await jsonCheckout.json();
    assert.ok(jsonBody.id);
    assert.match(jsonBody.url, /^https:\/\/checkout\.stripe\.com\//);
  });

  it("creates a subscription Checkout Session", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;

    const response = await dispatch("/api/stripe/checkout", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        offering: "supporter",
        idempotency_key: "client-supporter-monthly"
      })
    });

    assert.equal(response.status, 303);
    assert.equal(mock.state.checkoutCreates.length, 1);
    const created = mock.state.checkoutCreates[0];
    assert.equal(created.params.get("mode"), "subscription");
    assert.equal(created.params.get("line_items[0][price]"), PRICE_SUPPORTER);
    assert.equal(created.params.get("payment_method_types[0]"), null);
    assert.ok(created.idempotencyKey);

    const sponsor = await dispatch("/api/stripe/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        offering: "sponsor",
        idempotency_key: "client-sponsor-monthly"
      })
    });
    assert.equal(sponsor.status, 200);
    assert.equal(mock.state.checkoutCreates[1].params.get("line_items[0][price]"), PRICE_SPONSOR);
    assert.equal(mock.state.checkoutCreates[1].params.get("mode"), "subscription");
  });
});

describe("success and portal", () => {
  it("retrieves the live Checkout Session and issues a signed cookie", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();

    const checkout = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          offering: "support",
          amount: 1000,
          idempotency_key: "client-success-page"
        })
      },
      workerEnv
    );
    const created = await checkout.json();
    const live = mock.state.sessions.get(created.id);
    live.status = "complete";
    live.payment_status = "paid";
    live.customer = "cus_test_listener";
    live.amount_total = 1000;

    const success = await dispatch(`/support/success?session_id=${created.id}&status=paid`, {}, workerEnv);
    assert.equal(success.status, 200);
    const html = await success.text();
    assert.match(html, /paid/i);
    assert.match(html, /complete/i);
    assert.ok(mock.state.retrieved.some((item) => item.type === "checkout.session" && item.id === created.id));

    const setCookie = success.headers.get("set-cookie") || "";
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.ok(cookieFrom(success));
    assert.doesNotMatch(html, /Pirate Store/i);
  });

  it("enforces Customer Portal access control", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();

    const missing = await dispatch("/api/stripe/portal", { method: "POST" }, workerEnv);
    assert.equal(missing.status, 401);

    const tampered = await dispatch(
      "/api/stripe/portal",
      {
        method: "POST",
        headers: { cookie: "dewey_stripe_session=tampered.payload" }
      },
      workerEnv
    );
    assert.equal(tampered.status, 401);

    const checkout = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          offering: "supporter",
          idempotency_key: "client-portal-cookie"
        })
      },
      workerEnv
    );
    const created = await checkout.json();
    const live = mock.state.sessions.get(created.id);
    live.status = "complete";
    live.payment_status = "paid";
    live.customer = "cus_test_member";

    const success = await dispatch(`/support/success?session_id=${created.id}`, {}, workerEnv);
    const cookie = cookieFrom(success);
    assert.ok(cookie);

    const portal = await dispatch(
      "/api/stripe/portal",
      {
        method: "POST",
        headers: { cookie }
      },
      workerEnv
    );
    assert.equal(portal.status, 303);
    assert.equal(portal.headers.get("location"), "https://billing.stripe.com/p/session/test_mock_portal");
    assert.equal(mock.state.portalCreates.length, 1);
    assert.equal(mock.state.portalCreates[0].params.get("customer"), "cus_test_member");
    assert.equal(mock.state.portalCreates[0].params.get("return_url"), "https://deweyphillipsradio.com/support");
    assert.equal(mock.state.portalCreates[0].params.get("configuration"), PORTAL_CONFIG_ID);
  });
});

describe("webhooks", () => {
  async function seedCheckout(workerEnv, mock, key = "client-webhook-seed") {
    const checkout = await dispatch(
      "/api/stripe/checkout",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          offering: "support",
          amount: 1000,
          idempotency_key: key
        })
      },
      workerEnv
    );
    const created = await checkout.json();
    const live = mock.state.sessions.get(created.id);
    live.status = "complete";
    live.payment_status = "paid";
    live.customer = "cus_test_webhook";
    live.amount_total = 1000;
    return { created, live };
  }

  it("verifies webhook HMAC-SHA256 signatures", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();
    const { created, live } = await seedCheckout(workerEnv, mock, "client-webhook-hmac");

    const event = {
      id: "evt_test_valid",
      object: "event",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: created.id, object: "checkout.session", amount_total: 1, payment_status: "unpaid" } }
    };

    const valid = await signedWebhook(event);
    const ok = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: valid.headers, body: valid.payload },
      workerEnv
    );
    assert.equal(ok.status, 200);
    assert.ok(mock.state.retrieved.some((item) => item.id === created.id));
    assert.equal(live.payment_status, "paid");

    const invalid = await signedWebhook({ ...event, id: "evt_test_invalid" }, { secret: "whsec_wrong_mock_secret" });
    const bad = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: invalid.headers, body: invalid.payload },
      workerEnv
    );
    assert.equal(bad.status, 400);

    const expired = await signedWebhook(
      { ...event, id: "evt_test_expired" },
      { timestamp: Math.floor(Date.now() / 1000) - 60 * 10 }
    );
    const stale = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: expired.headers, body: expired.payload },
      workerEnv
    );
    assert.equal(stale.status, 400);
  });

  it("treats duplicate webhook deliveries as idempotent", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();
    const { created } = await seedCheckout(workerEnv, mock, "client-webhook-dup");

    const event = {
      id: "evt_test_duplicate",
      object: "event",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: created.id, object: "checkout.session" } }
    };
    const signed = await signedWebhook(event);

    const first = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: signed.headers, body: signed.payload },
      workerEnv
    );
    const retrievesAfterFirst = mock.state.retrieved.length;
    const second = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: signed.headers, body: signed.payload },
      workerEnv
    );

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(mock.state.retrieved.length, retrievesAfterFirst);
  });

  it("does not regress newer or terminal state when an older webhook arrives later", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();
    const { created, live } = await seedCheckout(workerEnv, mock, "client-webhook-order");

    const newer = {
      id: "evt_test_newer_paid",
      object: "event",
      type: "checkout.session.completed",
      created: 1_800_000_100,
      data: { object: { id: created.id, object: "checkout.session" } }
    };
    const newerSigned = await signedWebhook(newer);
    const paid = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: newerSigned.headers, body: newerSigned.payload },
      workerEnv
    );
    assert.equal(paid.status, 200);

    live.status = "open";
    live.payment_status = "unpaid";

    const older = {
      id: "evt_test_older_unpaid",
      object: "event",
      type: "checkout.session.completed",
      created: 1_800_000_000,
      data: { object: { id: created.id, object: "checkout.session", payment_status: "unpaid", status: "open" } }
    };
    const olderSigned = await signedWebhook(older);
    const late = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: olderSigned.headers, body: olderSigned.payload },
      workerEnv
    );
    assert.equal(late.status, 200);

    const success = await dispatch(`/support/success?session_id=${created.id}`, {}, workerEnv);
    const html = await success.text();
    assert.match(html, /Recorded status:\s*paid/i);
    assert.doesNotMatch(html, /Recorded status:\s*unpaid/i);
  });

  it("returns 503 when a webhook arrives before the local record is saved", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    mock.state.sessions.set("cs_test_early", {
      id: "cs_test_early",
      object: "checkout.session",
      status: "complete",
      payment_status: "paid",
      amount_total: 1000,
      customer: "cus_early",
      metadata: { local_ref: "missing-local-ref", expected_amount: "1000" },
      client_reference_id: "missing-local-ref"
    });

    const event = {
      id: "evt_test_early",
      object: "event",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: "cs_test_early", object: "checkout.session" } }
    };
    const signed = await signedWebhook(event);
    const response = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: signed.headers, body: signed.payload },
      env()
    );
    assert.equal(response.status, 503);
  });

  it("rejects webhook fulfillment when the live amount does not match", async () => {
    const mock = createStripeMock();
    globalThis.fetch = mock.mockFetch;
    const workerEnv = env();
    const { created, live } = await seedCheckout(workerEnv, mock, "client-webhook-amount");
    live.amount_total = 2500;

    const event = {
      id: "evt_test_amount_mismatch",
      object: "event",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: created.id, object: "checkout.session", amount_total: 1000 } }
    };
    const signed = await signedWebhook(event);
    const response = await dispatch(
      "/api/stripe/webhook",
      { method: "POST", headers: signed.headers, body: signed.payload },
      workerEnv
    );
    assert.equal(response.status, 400);
  });
});

describe("cancel page", () => {
  it("links back to support and home", async () => {
    const response = await dispatch("/support/cancel");
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /\/support/);
    assert.match(html, /href="\/"/);
    assert.doesNotMatch(html, /Pirate Store/i);
  });
});
