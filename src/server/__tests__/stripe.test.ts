import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { cancelMomentFor, clearCancelAt, mirrorStatus, setCancelAt, subscriptionFacts, verifyStripeSignature } from "../stripe";

/** Synthetic values only: a made-up secret and made-up ids. */
const SECRET = "whsec_test_not_a_real_secret";
const sign = (body: string, t: number, secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

describe("Stripe webhook signatures", () => {
  const body = JSON.stringify({ id: "evt_1", type: "customer.created", data: { object: { id: "cus_A1", email: "sam@example.test" } } });
  const now = 1_800_000_000;

  it("accepts Stripe's own signature", () => {
    expect(verifyStripeSignature(body, sign(body, now), SECRET, now)).toBe(true);
    // Stripe can send more than one v1 while a secret's being rolled
    expect(verifyStripeSignature(body, `${sign(body, now)},v1=${"0".repeat(64)}`, SECRET, now)).toBe(true);
  });
  it("refuses a changed body, the wrong secret, no header and old events", () => {
    expect(verifyStripeSignature(`${body} `, sign(body, now), SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, sign(body, now, "whsec_other"), SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, null, SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, "t=abc,v1=xyz", SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, sign(body, now - 301), SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, sign(body, now), "", now)).toBe(false);
  });
});

describe("reading Stripe subscriptions", () => {
  it("maps Stripe's statuses to the app's", () => {
    expect(mirrorStatus("trialing")).toBe("active");
    expect(mirrorStatus("unpaid")).toBe("past_due");
    expect(mirrorStatus("canceled")).toBe("ended");
    expect(mirrorStatus("active", true)).toBe("ended");
    expect(mirrorStatus("incomplete")).toBeNull();
  });
  it("keeps ids, status, the amount and two dates, from either API shape", () => {
    const pe = Date.parse("2027-01-14T10:30:00Z") / 1000;
    const old = { id: "sub_A1", customer: "cus_A1", status: "active", current_period_end: pe, cancel_at: null, items: { data: [{ price: { unit_amount: 12000 }, quantity: 1 }] } };
    expect(subscriptionFacts(old)).toEqual({ customer: "cus_A1", id: "sub_A1", status: "active", pence: 12000, periodEnd: "2027-01-14", cancelAt: null });
    const basil = { id: "sub_A1", customer: { id: "cus_A1" }, status: "past_due", items: { data: [{ current_period_end: pe, price: { unit_amount: 6000 }, quantity: 2 }] } };
    expect(subscriptionFacts(basil)).toMatchObject({ customer: "cus_A1", status: "past_due", pence: 12000, periodEnd: "2027-01-14" });
    expect(subscriptionFacts({ id: "sub_A1", status: "incomplete", customer: "cus_A1", current_period_end: pe })).toBeNull();
  });
  it("finds the exact moment a period ends on the notice's end date, so nothing's part-charged", () => {
    const anchor = Date.parse("2026-10-14T10:30:00Z") / 1000;
    const sub = { billing_cycle_anchor: anchor, current_period_end: Date.parse("2026-12-14T10:30:00Z") / 1000 };
    expect(cancelMomentFor(sub, "2027-02-14")).toBe(Date.parse("2027-02-14T10:30:00Z") / 1000);
    // no period ends that day: the last one before it
    expect(cancelMomentFor(sub, "2027-02-20")).toBe(Date.parse("2027-02-14T10:30:00Z") / 1000);
    // anchored on the 31st: February's is the 28th
    const end31 = { billing_cycle_anchor: Date.parse("2026-12-31T09:00:00Z") / 1000 };
    expect(cancelMomentFor(end31, "2027-02-28")).toBe(Date.parse("2027-02-28T09:00:00Z") / 1000);
  });
});

describe("Stripe calls", () => {
  afterEach(() => { delete process.env.STRIPE_SECRET_KEY; });

  it("does nothing without a key", async () => {
    let called = false;
    expect(await setCancelAt("sub_A1", "2027-02-14", async () => { called = true; return new Response("{}"); })).toBe(false);
    expect(called).toBe(false);
  });
  it("sets cancel_at to the period end, with no proration, and clears it again", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_notarealkey123";
    const anchor = Date.parse("2026-10-14T10:30:00Z") / 1000;
    const seen: { url: string; init: RequestInit }[] = [];
    const fetcher = async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify(init.method === "GET" ? { id: "sub_A1", billing_cycle_anchor: anchor } : { id: "sub_A1" }), { status: 200 });
    };
    expect(await setCancelAt("sub_A1", "2027-02-14", fetcher)).toBe(true);
    expect(seen[0]!.url).toBe("https://api.stripe.com/v1/subscriptions/sub_A1");
    expect((seen[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_notarealkey123");
    const form = new URLSearchParams(String(seen[1]!.init.body));
    expect(form.get("cancel_at")).toBe(String(Date.parse("2027-02-14T10:30:00Z") / 1000));
    expect(form.get("proration_behavior")).toBe("none");
    expect((seen[1]!.init.headers as Record<string, string>)["Idempotency-Key"]).toBe("notice:sub_A1:2027-02-14");
    expect(await clearCancelAt("sub_A1", fetcher)).toBe(true);
    expect(new URLSearchParams(String(seen[2]!.init.body)).get("cancel_at")).toBe("");
    // a bad id never reaches Stripe
    expect(await setCancelAt("sub_A1/../customers", "2027-02-14", fetcher)).toBe(false);
    expect(seen).toHaveLength(3);
  });
});
