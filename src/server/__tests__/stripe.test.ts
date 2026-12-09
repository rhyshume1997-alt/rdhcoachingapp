import { afterEach, describe, expect, it } from "vitest";
import { formEncode, ourStatus, signWebhook, stripe, stripeConfigured, stripeMode, subSummary, verifyWebhook, type StripeSub } from "../stripe";

const SECRET = "whsec_test_0123456789abcdef";
const body = JSON.stringify({ id: "evt_1", type: "invoice.paid", created: 1, data: { object: { id: "in_1" } } });

describe("stripe webhooks", () => {
  it("takes a body signed with the secret in the last five minutes", () => {
    const now = 1_800_000_000;
    expect(verifyWebhook(body, signWebhook(body, SECRET, now), SECRET, now)?.id).toBe("evt_1");
    // Stripe sends one v1 per live secret while rolling it; any match will do
    const h = `${signWebhook(body, SECRET, now)},v1=${"0".repeat(64)}`;
    expect(verifyWebhook(body, h, SECRET, now)).not.toBeNull();
  });
  it("turns away a changed body, the wrong secret, an old or future time, and junk", () => {
    const now = 1_800_000_000;
    const h = signWebhook(body, SECRET, now);
    expect(verifyWebhook(body.replace("in_1", "in_2"), h, SECRET, now)).toBeNull();
    expect(verifyWebhook(body, h, "whsec_other_secret_000", now)).toBeNull();
    expect(verifyWebhook(body, h, SECRET, now + 301)).toBeNull();
    expect(verifyWebhook(body, h, SECRET, now - 301)).toBeNull();
    expect(verifyWebhook(body, null, SECRET, now)).toBeNull();
    expect(verifyWebhook(body, "t=abc,v1=def", SECRET, now)).toBeNull();
    expect(verifyWebhook(body, h.replace(/v1=/, "v0="), SECRET, now)).toBeNull();
    const notEvent = JSON.stringify({ hello: 1 });
    expect(verifyWebhook(notEvent, signWebhook(notEvent, SECRET, now), SECRET, now)).toBeNull();
  });
});

describe("stripe calls", () => {
  afterEach(() => { delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_LIVE; delete process.env.STRIPE_API_BASE; });

  it("is off without a key, and won't use a live key unless told to", () => {
    expect(stripeMode()).toBeNull();
    process.env.STRIPE_SECRET_KEY = "sk_live_abcdefgh12345678";
    expect(stripeConfigured()).toBe(false);
    process.env.STRIPE_LIVE = "1";
    expect(stripeMode()).toBe("live");
    // a live key never goes anywhere but Stripe
    process.env.STRIPE_API_BASE = "http://127.0.0.1:9999";
    expect(stripeConfigured()).toBe(false);
    process.env.STRIPE_SECRET_KEY = "rk_test_abcdefgh12345678";
    expect(stripeConfigured()).toBe(true);
    process.env.STRIPE_SECRET_KEY = "pk_test_abcdefgh12345678";
    expect(stripeConfigured()).toBe(false);
  });

  it("sends the key, a pinned version and form fields, and never calls out when off", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const f = async (url: string | URL | Request, init?: RequestInit) => { seen = { url: String(url), init: init! }; return new Response(JSON.stringify({ id: "x" }), { status: 200 }); };
    await expect(stripe("POST", "/v1/coupons", { percent_off: 25 }, { fetcher: f })).rejects.toThrow();
    expect(seen).toBeNull();
    process.env.STRIPE_SECRET_KEY = "sk_test_abcdefgh12345678";
    await stripe("POST", "/v1/coupons", { percent_off: 25, duration: "once", "metadata[a]": "b", skip: undefined }, { fetcher: f, idempotencyKey: "k1" });
    expect(seen!.url).toBe("https://api.stripe.com/v1/coupons");
    const h = seen!.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer sk_test_abcdefgh12345678");
    expect(h["stripe-version"]).toBe("2024-06-20");
    expect(h["idempotency-key"]).toBe("k1");
    expect(seen!.init.body).toBe("percent_off=25&duration=once&metadata%5Ba%5D=b");
    await stripe("GET", "/v1/subscriptions/sub_1", { expand: ["customer", "default_payment_method"] }, { fetcher: f });
    expect(seen!.url).toBe("https://api.stripe.com/v1/subscriptions/sub_1?expand%5B%5D=customer&expand%5B%5D=default_payment_method");
    const err = async () => new Response(JSON.stringify({ error: { code: "resource_missing", message: "No such" } }), { status: 404 });
    await expect(stripe("GET", "/v1/x", {}, { fetcher: err })).rejects.toMatchObject({ status: 404, code: "resource_missing" });
  });

  it("encodes lists and leaves out empty values", () => {
    expect(formEncode({ a: 1, b: null, c: ["x", "y"], d: false })).toBe("a=1&c%5B%5D=x&c%5B%5D=y&d=false");
  });
});

describe("what's kept from a subscription", () => {
  const sub = (over: Partial<StripeSub> = {}): StripeSub => ({
    id: "sub_1", customer: { id: "cus_1", email: "a@x.test" }, status: "active", cancel_at_period_end: false, current_period_end: Date.UTC(2027, 0, 14) / 1000,
    items: { data: [{ price: { unit_amount: 14900, recurring: { interval: "month" } }, quantity: 1 }] },
    default_payment_method: { id: "pm_1", type: "card", card: { last4: "4242", fingerprint: "fp_abcdefgh" } }, latest_invoice: "in_9", ...over,
  });
  it("keeps amount, date, last four and the card's fingerprint, nothing else", () => {
    expect(subSummary(sub())).toEqual({ id: "sub_1", customer: "cus_1", customerEmail: "a@x.test", status: "active", cancelAtEnd: false, periodEnd: "2027-01-14", amountPence: 14900, kind: "card", last4: "4242", fingerprint: "fp_abcdefgh", latestInvoice: "in_9" });
  });
  it("reads Direct Debit, the customer's default method, and odd last fours safely", () => {
    expect(subSummary(sub({ default_payment_method: { id: "pm", type: "bacs_debit", bacs_debit: { last4: "6789", fingerprint: "fp_bacs_0001" } } }))).toMatchObject({ kind: "bacs", last4: "6789" });
    expect(subSummary(sub({ default_payment_method: null, customer: { id: "cus_1", invoice_settings: { default_payment_method: { id: "pm", type: "card", card: { last4: "1881" } } } } }))).toMatchObject({ kind: "card", last4: "1881", fingerprint: null });
    expect(subSummary(sub({ default_payment_method: { id: "pm", type: "card", card: { last4: "12a4" } } })).last4).toBeNull();
    expect(subSummary(sub({ default_payment_method: "pm_unexpanded" })).kind).toBeNull();
  });
  it("maps Stripe's statuses, and an unpaid first month isn't a plan yet", () => {
    expect(["active", "trialing", "past_due", "unpaid", "paused", "canceled", "incomplete_expired", "incomplete"].map(ourStatus))
      .toEqual(["active", "active", "past_due", "past_due", "paused", "ended", "ended", null]);
  });
});
