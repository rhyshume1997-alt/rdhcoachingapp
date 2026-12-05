import { describe, expect, it } from "vitest";
import { giveNotice, inCoolingOff, paymentLinkFor, paymentLinkProblem, referralCode, referralProblem, referralSummary, rewardDue, stripeFee, ukMobile, whatsAppLink, withdrawNotice, type Subscription } from "../business/billing";

const sub: Subscription = { clientId: "c1", tierId: "tier_2", amountPence: 15000, nextPaymentOn: "2026-12-14", startedOn: "2025-09-08", method: { kind: "card", brand: "Visa", last4: "4242" }, status: "active" };

describe("billing", () => {
  it("works out Stripe's UK fees", () => {
    expect(stripeFee(15000, "card")).toBe(245);
    expect(stripeFee(15000, "bacs")).toBe(150);
    expect(stripeFee(1000, "bacs")).toBe(20);
    expect(stripeFee(60000, "bacs")).toBe(400);
  });
  it("ends coaching in one step, at the end of the paid period", () => {
    const r = giveNotice(sub, "2026-12-05", "Life's too busy");
    expect(r.sub).toMatchObject({ status: "ending", endsOn: "2026-12-14", noticeGivenOn: "2026-12-05" });
    expect(r.confirmation).toContain("Rhys has been told");
    expect(giveNotice(r.sub, "2026-12-06").sub).toBe(r.sub);
    expect(withdrawNotice(r.sub)).toEqual(sub);
  });
  it("knows the 14-day window", () => {
    expect(inCoolingOff({ ...sub, startedOn: "2026-11-25" }, "2026-12-05")).toBe(true);
    expect(inCoolingOff(sub, "2026-12-05")).toBe(false);
  });
});

describe("referrals", () => {
  it("makes a stable code", () => {
    expect(referralCode("Jamie", "c1")).toBe(referralCode("Jamie", "c1"));
    expect(referralCode("Jamie", "c1")).toMatch(/^JAMIE\d{3}$/);
  });
  it("only shows counts", () => {
    const s = referralSummary([
      { id: "a", referrerId: "c1", status: "joined", joinedOn: "2026-12-01" },
      { id: "b", referrerId: "c1", status: "rewarded", joinedOn: "2026-10-01", paidOn: "2026-10-01" },
      { id: "c", referrerId: "c1", status: "blocked", joinedOn: "2026-11-01" },
      { id: "d", referrerId: "c2", status: "paid", joinedOn: "2026-11-01" },
    ], "c1");
    expect(s).toEqual({ joined: 2, paid: 1, rewarded: 1 });
  });
  it("blocks self-referrals and same cards", () => {
    expect(referralProblem({ referrerEmail: "a@x.com", friendEmail: "A+2@x.com", friendWasClient: false })).toBe("self");
    expect(referralProblem({ referrerEmail: "a@x.com", friendEmail: "b@x.com", referrerCardFingerprint: "f", friendCardFingerprint: "f", friendWasClient: false })).toBe("same_card");
    expect(referralProblem({ referrerEmail: "a@x.com", friendEmail: "b@x.com", friendWasClient: true })).toBe("returning_client");
    expect(referralProblem({ referrerEmail: "a@x.com", friendEmail: "b@x.com", friendWasClient: false })).toBeNull();
  });
  it("rewards only after the friend's 14 days", () => {
    expect(rewardDue({ id: "a", referrerId: "c1", status: "paid", joinedOn: "2026-11-25", paidOn: "2026-11-25" }, "2026-12-05")).toBe(false);
    expect(rewardDue({ id: "a", referrerId: "c1", status: "paid", joinedOn: "2026-11-01", paidOn: "2026-11-01" }, "2026-12-05")).toBe(true);
  });
});

describe("links", () => {
  it("only accepts Stripe payment links and tags the client", () => {
    expect(paymentLinkProblem("https://evil.example/pay")).not.toBeNull();
    expect(paymentLinkProblem("https://buy.stripe.com/test_abc")).toBeNull();
    expect(paymentLinkFor("https://buy.stripe.com/test_abc", "c1")).toBe("https://buy.stripe.com/test_abc?client_reference_id=c1");
  });
  it("builds WhatsApp links from UK mobiles only", () => {
    expect(ukMobile("07700 900123")).toBe("447700900123");
    expect(ukMobile("+44 (0)20 7946 0000")).toBeNull();
    expect(whatsAppLink("07700900123", "Jamie")).toBe("https://wa.me/447700900123?text=Hi%20Rhys%2C%20it's%20Jamie.");
  });
});
