import { test } from "node:test";
import assert from "node:assert/strict";
import { hmacSha256Hex } from "../src/crypto.js";
import { stripeForm } from "../src/stripe.js";
import { call, register as registerWithStubs, signedWebhook, testEnv, TEST_WEBHOOK_SECRET } from "./helpers.js";

// Sign-in in tests uses the dev stub magic link. Turn stubs off right after, so checkout takes the real path.
async function register(ctx, email) {
  const stubs = ctx.DEV_STUBS;
  ctx.DEV_STUBS = "1";
  try {
    return await registerWithStubs(ctx, email);
  } finally {
    ctx.DEV_STUBS = stubs;
  }
}

/** Fake Stripe API: records every request and answers like Stripe does. */
function fakeStripe({ fail = false } = {}) {
  const calls = [];
  let n = 0;
  const fetch = async (url, init) => {
    const form = new URLSearchParams(init.body);
    calls.push({ url, headers: init.headers, form });
    if (fail) return new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "resource_missing" } }), { status: 400 });
    n += 1;
    if (url.endsWith("/billing_portal/sessions")) return Response.json({ id: `bps_${n}`, url: `https://billing.stripe.com/p/session/test_${n}` });
    return Response.json({ id: `cs_live_fake_${n}`, url: `https://checkout.stripe.com/c/pay/cs_live_fake_${n}` });
  };
  return { calls, fetch };
}

const TEST_PRICES = { test: { "king-oyster-thick-stem": { product: "prod_test_king", price: "price_test_king", amount_cents: 299 } }, live: {} };

function liveEnv(extra = {}) {
  const stripe = fakeStripe(extra.stripe || {});
  const ctx = testEnv({
    DEV_STUBS: "",
    STRIPE_SECRET_KEY: "sk_test_fake_not_real",
    STRIPE_PRICE_COACH: "price_coach_test",
    COACH_AUTOPILOT_ENABLED: "1",
    profilePriceTable: TEST_PRICES,
    fetch: stripe.fetch,
    ...extra.env,
  });
  return { ctx, stripe };
}

const unix = (ms) => Math.floor(ms / 1000);

function event(id, type, object) {
  return { id, object: "event", type, data: { object } };
}

async function hasCoach(ctx, token) {
  const me = await call(ctx, "GET", "/api/me", { token });
  return Boolean(me.data.grow_coach?.entitled);
}

test("stripeForm flattens nested params the way Stripe expects", () => {
  const form = stripeForm({ mode: "payment", metadata: { user_id: "7" }, line_items: [{ price: "price_1", quantity: 1 }], skip: undefined });
  assert.equal(form.get("mode"), "payment");
  assert.equal(form.get("metadata[user_id]"), "7");
  assert.equal(form.get("line_items[0][price]"), "price_1");
  assert.equal(form.get("line_items[0][quantity]"), "1");
  assert.equal(form.has("skip"), false);
});

test("without keys, checkout says coming soon and never calls Stripe", async () => {
  const stripe = fakeStripe();
  const ctx = testEnv({ DEV_STUBS: "", fetch: stripe.fetch });
  const { token } = await register(ctx, "nokeys@example.com");
  const res = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(res.status, 503);
  assert.equal(res.data.coming_soon, true);
  const caps = await call(ctx, "GET", "/api/capabilities");
  assert.equal(caps.data.payments, false);
  assert.equal(stripe.calls.length, 0);
});

test("profile checkout opens a real Stripe session with an idempotency key and stores it", async () => {
  const { ctx, stripe } = liveEnv();
  const { token, user } = await register(ctx, "buyer@example.com");
  const res = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.match(res.data.checkout_url, /^https:\/\/checkout\.stripe\.com\//);
  const [req] = stripe.calls;
  assert.equal(req.url, "https://api.stripe.com/v1/checkout/sessions");
  assert.match(req.headers["idempotency-key"], /^checkout-chk_/);
  assert.equal(req.form.get("mode"), "payment");
  assert.equal(req.form.get("metadata[user_id]"), String(user.id));
  assert.equal(req.form.get("metadata[item_id]"), "king-oyster-thick-stem");
  assert.equal(req.form.get("line_items[0][price]"), "price_test_king");
  assert.equal(req.form.has("line_items[0][price_data][unit_amount]"), false);
  assert.match(req.form.get("success_url"), /checkout=success/);
  // Stripe swaps in the session id; the site uses it as the analytics transaction id.
  assert.match(req.form.get("success_url"), /&session_id=\{CHECKOUT_SESSION_ID\}$/);
  const row = await ctx.db.one("SELECT * FROM checkouts WHERE id=?", [res.data.id]);
  assert.equal(row.status, "requires_payment");
});

test("a paid profile with no synced Stripe price says not available yet and never calls Stripe", async () => {
  const { ctx, stripe } = liveEnv({ env: { profilePriceTable: { test: {}, live: {} } } });
  const { token } = await register(ctx, "noprice@example.com");
  const res = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(res.status, 503);
  assert.equal(res.data.coming_soon, true);
  assert.match(res.data.error, /not available yet/);
  assert.equal(stripe.calls.length, 0);
});

test("a stale synced price (amount changed) is treated as missing", async () => {
  const stale = { test: { "king-oyster-thick-stem": { product: "prod_x", price: "price_old", amount_cents: 199 } }, live: {} };
  const { ctx, stripe } = liveEnv({ env: { profilePriceTable: stale } });
  const { token } = await register(ctx, "stale@example.com");
  const res = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(res.status, 503);
  assert.match(res.data.error, /not available yet/);
  assert.equal(stripe.calls.length, 0);
});

test("a live key reads only the live price table", async () => {
  const { profilePriceFor, stripeMode } = await import("../src/stripe.js");
  const profile = { id: "king-oyster-thick-stem", pricing: { amount_cents: 299 } };
  assert.equal(stripeMode({ STRIPE_SECRET_KEY: "sk_test_x" }), "test");
  assert.equal(stripeMode({ STRIPE_SECRET_KEY: "rk_live_x" }), "live");
  assert.equal(profilePriceFor({ STRIPE_SECRET_KEY: "sk_live_x", profilePriceTable: TEST_PRICES }, profile), null);
  assert.equal(profilePriceFor({ STRIPE_SECRET_KEY: "sk_test_x", profilePriceTable: TEST_PRICES }, profile).price, "price_test_king");
});

test("a Stripe error returns a friendly 502 and stores nothing", async () => {
  const { ctx } = liveEnv({ stripe: { fail: true } });
  const { token } = await register(ctx, "err@example.com");
  const res = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(res.status, 502);
  assert.doesNotMatch(JSON.stringify(res.data), /sk_test|resource_missing/);
  const me = await call(ctx, "GET", "/api/me", { token });
  const rows = await ctx.db.all("SELECT * FROM checkouts WHERE user_id=? AND item_id=? AND status=? ORDER BY created_at DESC", [
    me.data.user.id,
    "king-oyster-thick-stem",
    "requires_payment",
  ]);
  assert.equal(rows.length, 0);
});

test("yearly is 18% under twelve monthly payments", async () => {
  const { COACH_PLANS, COACH_YEARLY_SAVINGS_PERCENT, coachPlanId } = await import("../src/coach-learn.js");
  assert.equal(COACH_PLANS.monthly.amount_cents, 499);
  assert.equal(COACH_PLANS.yearly.amount_cents, 4900);
  assert.equal(12 * 499, 5988);
  assert.ok(Math.abs((1 - 4900 / 5988) * 100 - 18.2) < 0.05);
  assert.equal(COACH_YEARLY_SAVINGS_PERCENT, 18);
  assert.equal(coachPlanId(undefined), "monthly");
  assert.equal(coachPlanId("Yearly"), "yearly");
  assert.equal(coachPlanId("weekly"), "");
});

test("price ids: STRIPE_PRICE_MONTHLY wins, STRIPE_PRICE_COACH still works for monthly, yearly has its own", async () => {
  const { coachPriceId } = await import("../src/stripe.js");
  assert.equal(coachPriceId({ STRIPE_PRICE_COACH: "price_old" }, "monthly"), "price_old");
  assert.equal(coachPriceId({ STRIPE_PRICE_COACH: "price_old", STRIPE_PRICE_MONTHLY: "price_m" }, "monthly"), "price_m");
  assert.equal(coachPriceId({ STRIPE_PRICE_COACH: "price_old" }, "yearly"), "");
  assert.equal(coachPriceId({ STRIPE_PRICE_YEARLY: "price_y" }, "yearly"), "price_y");
  assert.equal(coachPriceId({ STRIPE_PRICE_YEARLY: "price_y" }), "");
  assert.equal(coachPriceId({ STRIPE_PRICE_MONTHLY: "price_m" }, "weekly"), "");
});

test("a missing yearly price id says not available yet and never calls Stripe; monthly still works", async () => {
  const { ctx, stripe } = liveEnv({ env: { STRIPE_PRICE_COACH: "", STRIPE_PRICE_MONTHLY: "price_m" } });
  const { token } = await register(ctx, "yearlymissing@example.com");
  const catalog = await call(ctx, "GET", "/api/coach", { token });
  assert.deepEqual(catalog.data.product.plans.map((p) => [p.id, p.available]), [["monthly", true], ["yearly", false]]);
  const yearly = await call(ctx, "POST", "/api/coach/subscribe", { token, body: { plan: "yearly" } });
  assert.equal(yearly.status, 503);
  assert.equal(yearly.data.coming_soon, true);
  assert.match(yearly.data.error, /not available yet/);
  assert.equal(stripe.calls.length, 0);
  const bad = await call(ctx, "POST", "/api/coach/subscribe", { token, body: { plan: "weekly" } });
  assert.equal(bad.status, 400);
  const monthly = await call(ctx, "POST", "/api/coach/subscribe", { token, body: { plan: "monthly" } });
  assert.equal(monthly.status, 200, JSON.stringify(monthly.data));
  assert.equal(stripe.calls[0].form.get("line_items[0][price]"), "price_m");  assert.match(stripe.calls[0].form.get("success_url"), /\/account\?checkout=success&session_id=\{CHECKOUT_SESSION_ID\}#billing$/);
});

test("yearly checkout uses the yearly price, and its webhooks give a year of access", async () => {
  const { ctx, stripe } = liveEnv({ env: { STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y" } });
  const { token, user } = await register(ctx, "yearly@example.com");
  const session = await call(ctx, "POST", "/api/coach/subscribe", { token, body: { plan: "yearly" } });
  assert.equal(session.status, 200, JSON.stringify(session.data));
  assert.equal(session.data.amount_cents, 4900);
  const req = stripe.calls[0];
  assert.equal(req.form.get("mode"), "subscription");
  assert.equal(req.form.get("line_items[0][price]"), "price_y");
  assert.equal(req.form.get("subscription_data[metadata][plan]"), "yearly");
  const row = await ctx.db.one("SELECT * FROM checkouts WHERE id=?", [session.data.id]);
  assert.equal(row.amount_cents, 4900);
  assert.equal(JSON.parse(row.details).plan, "yearly");

  const metadata = { user_id: String(user.id), item_id: "grow-coach", plan: "yearly" };
  const done = await signedWebhook(
    ctx,
    event("evt_y_done", "checkout.session.completed", {
      id: session.data.id,
      mode: "subscription",
      payment_status: "paid",
      customer: "cus_y",
      subscription: "sub_y",
      metadata,
    })
  );
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const day = 24 * 3600 * 1000;
  let sub = await ctx.db.one("SELECT * FROM coach_subs WHERE user_id=?", [user.id]);
  assert.ok(new Date(sub.period_end).getTime() > Date.now() + 360 * day, "yearly checkout opens a year, not a month");

  const end = Date.now() + 366 * day;
  const paid = await signedWebhook(
    ctx,
    event("evt_y_inv", "invoice.paid", {
      id: "in_y",
      parent: { subscription_details: { metadata, subscription: "sub_y" } },
      lines: { data: [{ period: { start: unix(Date.now()), end: unix(end) }, metadata }] },
    })
  );
  assert.equal(paid.status, 200, JSON.stringify(paid.data));
  sub = await ctx.db.one("SELECT * FROM coach_subs WHERE user_id=?", [user.id]);
  assert.ok(new Date(sub.period_end).getTime() > end, "yearly renewal sets the end from Stripe plus grace");
  assert.equal(await hasCoach(ctx, token), true);

  const gone = await signedWebhook(ctx, event("evt_y_del", "customer.subscription.deleted", { id: "sub_y", status: "canceled", metadata }));
  assert.equal(gone.status, 200);
  assert.equal(await hasCoach(ctx, token), false);
});

test("Coach needs a price id before checkout opens", async () => {
  const { ctx, stripe } = liveEnv({ env: { STRIPE_PRICE_COACH: "" } });
  const { token } = await register(ctx, "noprice@example.com");
  const res = await call(ctx, "POST", "/api/coach/subscribe", { token, body: {} });
  assert.equal(res.status, 503);
  assert.equal(res.data.coming_soon, true);
  assert.equal(stripe.calls.length, 0);
});

test("Coach subscribe stays hidden without COACH_PUBLIC even with keys", async () => {
  const { ctx, stripe } = liveEnv({ env: { COACH_PUBLIC: "" } });
  const { token } = await register(ctx, "hidden@example.com");
  const res = await call(ctx, "POST", "/api/coach/subscribe", { token, body: {} });
  assert.equal(res.status, 404);
  assert.equal(stripe.calls.length, 0);
});

test("with COACH_PUBLIC off, only a beta user can open a real Coach checkout once Stripe is set", async () => {
  const { ctx, stripe } = liveEnv({ env: { COACH_PUBLIC: "", STRIPE_PRICE_COACH: "", STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y" } });
  const stranger = await register(ctx, "stranger@example.com");
  const beta = await register(ctx, "beta-buyer@example.com");
  ctx.COACH_BETA_USER_IDS = String(beta.user.id);
  const hidden = await call(ctx, "POST", "/api/coach/subscribe", { token: stranger.token, body: { plan: "monthly" } });
  assert.equal(hidden.status, 404);
  assert.equal(stripe.calls.length, 0);
  const publicView = await call(ctx, "GET", "/api/coach");
  assert.equal(publicView.data.available, false);
  for (const [plan, price] of [["monthly", "price_m"], ["yearly", "price_y"]]) {
    const res = await call(ctx, "POST", "/api/coach/subscribe", { token: beta.token, body: { plan } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(stripe.calls.at(-1).form.get("line_items[0][price]"), price);
    assert.equal(stripe.calls.at(-1).form.get("metadata[plan]"), plan);
  }
});

test("Coach lifecycle: pay, renew, cancel at period end keeps access, deletion removes it", async () => {
  const { ctx, stripe } = liveEnv();
  const { token, user } = await register(ctx, "coachlife@example.com");
  const session = await call(ctx, "POST", "/api/coach/subscribe", { token, body: {} });
  assert.equal(session.status, 200, JSON.stringify(session.data));
  const req = stripe.calls[0];
  assert.equal(req.form.get("mode"), "subscription");
  assert.equal(req.form.get("line_items[0][price]"), "price_coach_test");
  assert.equal(req.form.get("subscription_data[metadata][user_id]"), String(user.id));
  assert.equal(req.form.get("subscription_data[metadata][item_id]"), "grow-coach");
  assert.equal(await hasCoach(ctx, token), false);

  const metadata = { user_id: String(user.id), item_id: "grow-coach" };
  const done = await signedWebhook(
    ctx,
    event("evt_cs_done", "checkout.session.completed", {
      id: session.data.id,
      object: "checkout.session",
      mode: "subscription",
      payment_status: "paid",
      client_reference_id: String(user.id),
      customer: "cus_test_1",
      subscription: "sub_test_1",
      metadata,
    })
  );
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(await hasCoach(ctx, token), true);
  // Coach never writes an entitlements row, so a cancel can take it away.
  assert.equal((await ctx.db.all("SELECT * FROM entitlements WHERE user_id=?", [user.id])).length, 0);

  const again = await call(ctx, "POST", "/api/coach/subscribe", { token, body: {} });
  assert.equal(again.status, 409);

  const end = Date.now() + 31 * 24 * 3600 * 1000;
  const paid = await signedWebhook(
    ctx,
    event("evt_inv_1", "invoice.paid", {
      id: "in_1",
      object: "invoice",
      parent: { subscription_details: { metadata, subscription: "sub_test_1" } },
      lines: { data: [{ period: { start: unix(Date.now()), end: unix(end) }, metadata }] },
    })
  );
  assert.equal(paid.status, 200, JSON.stringify(paid.data));
  const sub = await ctx.db.one("SELECT * FROM coach_subs WHERE user_id=?", [user.id]);
  assert.ok(new Date(sub.period_end).getTime() > end, "period end includes the grace window");

  const portal = await call(ctx, "POST", "/api/billing/portal", { token, body: {} });
  assert.equal(portal.status, 200, JSON.stringify(portal.data));
  assert.match(portal.data.url, /^https:\/\/billing\.stripe\.com\//);
  assert.equal(stripe.calls.at(-1).form.get("customer"), "cus_test_1");
  const me = await call(ctx, "GET", "/api/me", { token });
  assert.equal(me.data.billing_portal, true);

  const scheduled = await signedWebhook(
    ctx,
    event("evt_sub_upd", "customer.subscription.updated", { id: "sub_test_1", object: "subscription", status: "active", cancel_at_period_end: true, metadata })
  );
  assert.equal(scheduled.status, 200);
  assert.equal(await hasCoach(ctx, token), true, "cancel at period end keeps what they paid for");

  const gone = await signedWebhook(
    ctx,
    event("evt_sub_del", "customer.subscription.deleted", { id: "sub_test_1", object: "subscription", status: "canceled", metadata })
  );
  assert.equal(gone.status, 200, JSON.stringify(gone.data));
  assert.equal(await hasCoach(ctx, token), false);

  // A late replay of the old checkout event does not bring access back.
  const replay = await signedWebhook(
    ctx,
    event("evt_cs_done", "checkout.session.completed", { id: session.data.id, payment_status: "paid", metadata })
  );
  assert.equal(replay.data.replayed, true);
  assert.equal(await hasCoach(ctx, token), false);
});

test("unpaid sessions wait for async success; unknown events are acknowledged", async () => {
  const { ctx } = liveEnv();
  const { token, user } = await register(ctx, "async@example.com");
  const session = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  const object = { id: session.data.id, payment_status: "unpaid", metadata: { user_id: String(user.id), item_id: "king-oyster-thick-stem" } };
  const pending = await signedWebhook(ctx, event("evt_unpaid", "checkout.session.completed", object));
  assert.equal(pending.status, 200);
  assert.equal(pending.data.ignored, true);
  assert.equal((await ctx.db.all("SELECT * FROM entitlements WHERE user_id=?", [user.id])).length, 0);

  const ok = await signedWebhook(ctx, event("evt_async_ok", "checkout.session.async_payment_succeeded", { ...object, payment_status: "paid" }));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await ctx.db.all("SELECT * FROM entitlements WHERE user_id=?", [user.id])).length, 1);

  const other = await signedWebhook(ctx, event("evt_other", "charge.refunded", { id: "ch_1" }));
  assert.equal(other.status, 200);
  assert.equal(other.data.ignored, true);

  const stranger = await signedWebhook(ctx, event("evt_stranger", "checkout.session.completed", { id: "cs_unknown", payment_status: "paid" }));
  assert.equal(stranger.status, 200);
  assert.equal(stranger.data.ignored, true);
});

test("webhook accepts any matching v1 signature while a secret rolls, and rejects all-wrong ones", async () => {
  const { ctx } = liveEnv();
  const raw = JSON.stringify(event("evt_roll", "charge.refunded", { id: "ch_2" }));
  const t = String(unix(Date.now()));
  const good = await hmacSha256Hex(TEST_WEBHOOK_SECRET, `${t}.${raw}`);
  const bad = await hmacSha256Hex("whsec_old_secret", `${t}.${raw}`);
  const send = (header) => call(ctx, "POST", "/api/payments/webhook", { rawBody: raw, headers: { "content-type": "application/json", "stripe-signature": header } });
  assert.equal((await send(`t=${t},v1=${bad},v1=${good}`)).status, 200);
  assert.equal((await send(`t=${t},v1=${bad},v1=${bad}`)).status, 401);
  assert.equal((await send(`t=${unix(Date.now()) - 3600},v1=${good}`)).status, 401);
});

test("billing portal is only for people with a paid plan", async () => {
  const { ctx, stripe } = liveEnv();
  const { token } = await register(ctx, "noplan@example.com");
  const res = await call(ctx, "POST", "/api/billing/portal", { token, body: {} });
  assert.equal(res.status, 404);
  assert.equal(stripe.calls.length, 0);
  const me = await call(ctx, "GET", "/api/me", { token });
  assert.equal(me.data.billing_portal, false);
  const anon = await call(ctx, "POST", "/api/billing/portal", { body: {} });
  assert.equal(anon.status, 401);
});

test("a profile the buyer already owns cannot be bought twice", async () => {
  const { ctx, stripe } = liveEnv();
  const { token, user } = await register(ctx, "owner-twice@example.com");
  const first = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const done = await signedWebhook(
    ctx,
    event("evt_owned_1", "checkout.session.completed", {
      id: first.data.id,
      object: "checkout.session",
      payment_status: "paid",
      client_reference_id: String(user.id),
      metadata: { user_id: String(user.id), item_id: "king-oyster-thick-stem" },
    })
  );
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const profile = await call(ctx, "GET", "/api/profiles/king-oyster-thick-stem", { token });
  assert.equal(profile.data.unlocked, true);
  const callsBefore = stripe.calls.length;
  const again = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(again.status, 409);
  assert.deepEqual(again.data, { error: "already owned" });
  assert.equal(stripe.calls.length, callsBefore, "no second Stripe session");
});

test("webhook events for an unknown user or checkout are skipped with a 200, so Stripe stops retrying", async () => {
  const { ctx } = liveEnv();
  const logs = [];
  const orig = console.log;
  console.log = (line) => logs.push(String(line));
  try {
    const meta = { user_id: "999999", item_id: "grow-coach" };
    const end = unix(Date.now()) + 30 * 86400;
    const events = [
      event("evt_ghost_inv", "invoice.paid", { id: "in_ghost", object: "invoice", parent: { subscription_details: { metadata: meta } }, lines: { data: [{ metadata: meta, period: { end } }] } }),
      event("evt_ghost_upd", "customer.subscription.updated", { id: "sub_ghost", object: "subscription", status: "canceled", metadata: meta }),
      event("evt_ghost_del", "customer.subscription.deleted", { id: "sub_ghost", object: "subscription", status: "canceled", metadata: meta }),
      event("evt_ghost_cs", "checkout.session.completed", { id: "cs_test_ghost", object: "checkout.session", payment_status: "paid", metadata: meta }),
      event("evt_ghost_exp", "checkout.session.expired", { id: "cs_test_ghost", object: "checkout.session", metadata: meta }),
    ];
    for (const evt of events) {
      const res = await signedWebhook(ctx, evt);
      assert.equal(res.status, 200, `${evt.type}: ${JSON.stringify(res.data)}`);
      assert.equal(res.data.ignored, true, evt.type);
      assert.match(res.data.reason, /^unknown (user|checkout)$/, evt.type);
      const again = await signedWebhook(ctx, evt);
      assert.equal(again.data.replayed, true, `${evt.type} is recorded, so a resend is a no-op`);
    }
    assert.equal(await ctx.db.one("SELECT * FROM coach_subs WHERE user_id=?", [999999]), null);
    const skipped = logs.filter((l) => l.includes("stripe event skipped"));
    assert.equal(skipped.length, events.length);
  } finally {
    console.log = orig;
  }
});

async function buyProfile(ctx, token, user, n) {
  const opened = await call(ctx, "POST", "/api/profiles/king-oyster-thick-stem/checkout", { token, body: {} });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const done = await signedWebhook(
    ctx,
    event(`evt_buy_${n}`, "checkout.session.completed", {
      id: opened.data.id,
      object: "checkout.session",
      payment_status: "paid",
      client_reference_id: String(user.id),
      payment_intent: `pi_buy_${n}`,
      metadata: { user_id: String(user.id), item_id: "king-oyster-thick-stem" },
    })
  );
  assert.equal(done.status, 200, JSON.stringify(done.data));
  return opened.data.id;
}

function chargeRefunded(id, n, { amount = 299, refunded, metadata, payment_intent = `pi_buy_${n}` } = {}) {
  return event(id, "charge.refunded", {
    id: `ch_buy_${n}`,
    object: "charge",
    amount,
    amount_refunded: refunded,
    refunded: refunded >= amount,
    livemode: false,
    payment_intent,
    metadata,
  });
}

async function unlocked(ctx, token) {
  const res = await call(ctx, "GET", "/api/profiles/king-oyster-thick-stem", { token });
  return res.data.unlocked;
}

test("a partial refund keeps the profile unlock; the full refund after it revokes it once", async () => {
  const { ctx } = liveEnv();
  const { token, user } = await register(ctx, "refund-partial@example.com");
  await buyProfile(ctx, token, user, 1);
  assert.equal(await unlocked(ctx, token), true);
  const meta = { user_id: String(user.id), item_id: "king-oyster-thick-stem" };

  const partial = await signedWebhook(ctx, chargeRefunded("evt_ref_p1", 1, { refunded: 100, metadata: meta }));
  assert.equal(partial.status, 200, JSON.stringify(partial.data));
  assert.equal(await unlocked(ctx, token), true, "partial refund keeps the unlock");

  const full = await signedWebhook(ctx, chargeRefunded("evt_ref_f1", 1, { refunded: 299, metadata: meta }));
  assert.equal(full.status, 200, JSON.stringify(full.data));
  assert.equal(await unlocked(ctx, token), false, "full refund takes it away");

  // A late, older partial event must not undo or double count anything.
  const late = await signedWebhook(ctx, chargeRefunded("evt_ref_p0", 1, { refunded: 50, metadata: meta }));
  assert.equal(late.status, 200);
  const again = await signedWebhook(ctx, chargeRefunded("evt_ref_f1", 1, { refunded: 299, metadata: meta }));
  assert.equal(again.data.replayed, true);

  const row = await ctx.db.one("SELECT * FROM checkouts WHERE user_id=? AND item_id=? ORDER BY created_at DESC", [user.id, "king-oyster-thick-stem"]);
  assert.equal(row.status, "paid", "status stays paid so the funnel still counts the sale");
  const saved = JSON.parse(row.details).refunds.ch_buy_1;
  assert.equal(saved.refunded_cents, 299);
  assert.equal(saved.full, true);
  assert.equal(saved.revoked, true);

  // They can buy it again after a full refund.
  await buyProfile(ctx, token, user, 2);
  assert.equal(await unlocked(ctx, token), true);
});

test("a refund matched only by payment intent (no metadata) still revokes the unlock", async () => {
  const { ctx } = liveEnv();
  const { token, user } = await register(ctx, "refund-pi@example.com");
  await buyProfile(ctx, token, user, 3);
  const res = await signedWebhook(ctx, chargeRefunded("evt_ref_pi", 3, { refunded: 299 }));
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(await unlocked(ctx, token), false);
});

test("a full refund of an old charge does not revoke a newer purchase of the same profile", async () => {
  const { ctx } = liveEnv();
  const { token, user } = await register(ctx, "refund-rebuy@example.com");
  const meta = { user_id: String(user.id), item_id: "king-oyster-thick-stem" };
  await buyProfile(ctx, token, user, 4);
  await signedWebhook(ctx, chargeRefunded("evt_ref_r1", 4, { refunded: 299, metadata: meta }));
  assert.equal(await unlocked(ctx, token), false);
  await buyProfile(ctx, token, user, 5);
  assert.equal(await unlocked(ctx, token), true);
  // Stripe sends one more refund event on the first charge (say a refund update). The new unlock stays.
  const res = await signedWebhook(ctx, chargeRefunded("evt_ref_r1b", 4, { refunded: 299, metadata: meta }));
  assert.equal(res.status, 200);
  assert.equal(await unlocked(ctx, token), true);
});

test("a refund for a charge we never sold is skipped with a 200", async () => {
  const { ctx } = liveEnv();
  const logs = [];
  const orig = console.log;
  console.log = (line) => logs.push(String(line));
  try {
    const res = await signedWebhook(ctx, chargeRefunded("evt_ref_ghost", 99, { refunded: 500, amount: 500, metadata: { user_id: "999999", item_id: "king-oyster-thick-stem" } }));
    assert.equal(res.status, 200);
    assert.equal(res.data.ignored, true);
    assert.equal(res.data.reason, "unknown charge");
  } finally {
    console.log = orig;
  }
});

test("a Coach refund is logged; access ends on the subscription cancel event, and /admin shows refunds", async () => {
  const { ctx } = liveEnv();
  const { token, user } = await register(ctx, "refund-coach@example.com");
  ctx.ADMIN_USER_IDS = String(user.id);
  const session = await call(ctx, "POST", "/api/coach/subscribe", { token, body: {} });
  assert.equal(session.status, 200, JSON.stringify(session.data));
  const metadata = { user_id: String(user.id), item_id: "grow-coach" };
  await signedWebhook(
    ctx,
    event("evt_cc_done", "checkout.session.completed", {
      id: session.data.id,
      object: "checkout.session",
      mode: "subscription",
      payment_status: "paid",
      client_reference_id: String(user.id),
      customer: "cus_refund_1",
      subscription: "sub_refund_1",
      metadata,
    })
  );
  assert.equal(await hasCoach(ctx, token), true);
  // Invoice charges carry no checkout metadata; match by customer.
  const refund = await signedWebhook(
    ctx,
    event("evt_cc_ref", "charge.refunded", { id: "ch_coach_1", object: "charge", amount: 900, amount_refunded: 900, refunded: true, customer: "cus_refund_1", metadata: {} })
  );
  assert.equal(refund.status, 200, JSON.stringify(refund.data));
  assert.equal(refund.data.ignored, undefined, JSON.stringify(refund.data));
  assert.equal(await hasCoach(ctx, token), true, "the refund alone does not cut Coach");
  await signedWebhook(ctx, event("evt_cc_del", "customer.subscription.deleted", { id: "sub_refund_1", object: "subscription", status: "canceled", customer: "cus_refund_1", metadata }));
  assert.equal(await hasCoach(ctx, token), false, "cancel with refund ends access");

  // Plus a profile refund, so admin shows both kinds.
  await buyProfile(ctx, token, user, 6);
  await signedWebhook(ctx, chargeRefunded("evt_ref_admin", 6, { refunded: 299, metadata: { user_id: String(user.id), item_id: "king-oyster-thick-stem" } }));
  const funnel = await call(ctx, "GET", "/api/admin/funnel", { token });
  assert.equal(funnel.status, 200, JSON.stringify(funnel.data));
  assert.equal(funnel.data.refunds.length, 2);
  const prof = funnel.data.refunds.find((r) => r.item_id === "king-oyster-thick-stem");
  assert.equal(prof.revoked, true);
  assert.equal(prof.refunded_cents, 299);
  assert.equal(prof.email, "refund-coach@example.com");
  const coach = funnel.data.refunds.find((r) => r.item_id === "grow-coach");
  assert.equal(coach.revoked, false);
  assert.ok(funnel.data.notes.refunds);
  const overview = await call(ctx, "GET", "/api/admin/overview", { token });
  assert.deepEqual(overview.data.refunds, { count: 2, unlocks_revoked: 1 });
});

// ---- Holiday offer: 25% off Grow Coach with HOLIDAY25 ----

import { coachOffer, HOLIDAY_OFFER } from "../src/coach-offer.js";

test("Coach checkout shows Stripe's promotion code box; one-time profile checkout does not", async () => {
  const { ctx, stripe } = liveEnv({ env: { STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y" } });
  const { token } = await register(ctx, "promo-box@example.com");
  for (const plan of ["monthly", "yearly"]) {
    const res = await call(ctx, "POST", "/api/coach/subscribe", { token, body: { plan } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const req = stripe.calls.at(-1);
    assert.equal(req.form.get("allow_promotion_codes"), "true", `${plan} lets the buyer enter a code`);
    // The base price is untouched: the code is applied by Stripe on its own page.
    assert.equal(req.form.get("line_items[0][price]"), plan === "yearly" ? "price_y" : "price_m");
    assert.equal(req.form.get("discounts[0][coupon]"), null);
  }
});

test("holiday offer: ends Dec 31 2026 11:59 PM Pacific and hides itself after", () => {
  assert.equal(HOLIDAY_OFFER.ends_at, "2027-01-01T07:59:59Z");
  // Same instant in Pacific time (PST, UTC-8).
  const pt = new Date(HOLIDAY_OFFER.ends_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour12: false });
  assert.match(pt, /12\/31\/2026, 23:59:59/);
  const before = Date.parse("2026-12-31T23:59:00-08:00");
  const after = Date.parse("2027-01-01T00:00:00-08:00");
  assert.deepEqual(
    { code: coachOffer({}, before).code, percent_off: coachOffer({}, before).percent_off, months: coachOffer({}, before).months, ends_label: coachOffer({}, before).ends_label },
    { code: "HOLIDAY25", percent_off: 25, months: 3, ends_label: "Dec 31" }
  );
  assert.equal(coachOffer({}, after), null);
  assert.equal(coachOffer({}, Date.parse("2027-06-01T00:00:00Z")), null);
  assert.equal(coachOffer({ COACH_OFFER_OFF: "1" }, before), null, "kill switch");
});

test("GET /api/coach carries the offer while it runs and null after the end date", async () => {
  const { ctx } = liveEnv({ env: { STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y", COACH_PUBLIC: "1" } });
  const realNow = Date.now;
  try {
    Date.now = () => Date.parse("2026-12-10T12:00:00-08:00");
    const live = await call(ctx, "GET", "/api/coach");
    assert.equal(live.data.available, true);
    assert.equal(live.data.offer.code, "HOLIDAY25");
    assert.equal(live.data.offer.percent_off, 25);
    // Base prices unchanged.
    assert.deepEqual(live.data.product.plans.map((p) => p.amount_cents), [499, 4900]);
    Date.now = () => Date.parse("2027-01-01T08:00:00Z");
    const over = await call(ctx, "GET", "/api/coach");
    assert.equal(over.data.offer, null);
    assert.deepEqual(over.data.product.plans.map((p) => p.amount_cents), [499, 4900]);
  } finally {
    Date.now = realNow;
  }
});
