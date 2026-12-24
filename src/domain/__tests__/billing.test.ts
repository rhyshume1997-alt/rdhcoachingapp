import { describe, expect, it } from "vitest";
import { addMonths, giveNotice, inCoolingOff, noticeEndDate, portalLinkProblem, paymentLinkFor, paymentLinkProblem, referralCode, referralProblem, referralSummary, rewardDue, stripeFee, ukMobile, ukMobileShown, whatsAppLink, withdrawNotice, type Subscription } from "../business/billing";

const sub: Subscription = { clientId: "c1", tierId: "tier_2", amountPence: 15000, nextPaymentOn: "2026-12-14", startedOn: "2025-09-08", method: { kind: "card", brand: "Visa", last4: "4242" }, status: "active" };

describe("billing", () => {
  it("works out Stripe's UK fees", () => {
    expect(stripeFee(15000, "card")).toBe(245);
    expect(stripeFee(15000, "bacs")).toBe(150);
    expect(stripeFee(1000, "bacs")).toBe(20);
    expect(stripeFee(60000, "bacs")).toBe(400);
  });
  it("ends coaching in one step, a month or more on, at the end of a paid period", () => {
    // paid to 14 Dec; a month from 5 Dec is 5 Jan, so the first period end after that is 14 Jan
    const r = giveNotice(sub, "2026-12-05", "Life's too busy");
    expect(r.sub).toMatchObject({ status: "ending", endsOn: "2027-01-14", noticeGivenOn: "2026-12-05" });
    expect(r.confirmation).toContain("Rhys has been told");
    expect(r.confirmation).toContain("2027-01-14");
    expect(giveNotice(r.sub, "2026-12-06").sub).toBe(r.sub);
    expect(withdrawNotice(r.sub)).toEqual(sub);
  });
  it("never ends it the day after a payment's due: the day before a payment still means a month or more", () => {
    expect(noticeEndDate("2026-12-13", "2026-12-14")).toEqual({ endsOn: "2027-01-14", fromBillingDate: true });
    // on the payment day itself, a month on is that day next month, which is a period end
    expect(noticeEndDate("2026-12-14", "2026-12-14").endsOn).toBe("2027-01-14");
    // the day after: the next one after a month is February's
    expect(noticeEndDate("2026-12-15", "2027-01-14").endsOn).toBe("2027-02-14");
    // a stale billing date in the past still steps on from itself
    expect(noticeEndDate("2026-12-05", "2026-09-14").endsOn).toBe("2027-01-14");
    // paid three months ahead: the end of what's paid for is already more than a month away
    expect(noticeEndDate("2026-12-05", "2027-03-01").endsOn).toBe("2027-03-01");
  });
  it("with no billing date, ends one calendar month after the notice day", () => {
    expect(noticeEndDate("2026-12-12")).toEqual({ endsOn: "2027-01-12", fromBillingDate: false });
    expect(noticeEndDate("2027-01-31", null)).toEqual({ endsOn: "2027-02-28", fromBillingDate: false });
    expect(noticeEndDate("2028-01-31").endsOn).toBe("2028-02-29");
  });
  it("counts months like Stripe: the 31st stays the 31st where the month has one", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2027-01-31", 2)).toBe("2027-03-31");
    expect(addMonths("2026-12-14", 1)).toBe("2027-01-14");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    // notice on 1 Mar, paid on the 31st: a month on is 1 Apr; 31 Mar is too soon, April has no 31st, so 30 Apr
    expect(noticeEndDate("2027-03-01", "2027-01-31").endsOn).toBe("2027-04-30");
  });
  it("takes only a Stripe portal link for card and bank details", () => {
    expect(portalLinkProblem("https://billing.stripe.com/p/login/abc123")).toBeNull();
    expect(portalLinkProblem("")).toBeNull();
    expect(portalLinkProblem("http://billing.stripe.com/p/login/abc")).not.toBeNull();
    expect(portalLinkProblem("https://buy.stripe.com/abc")).not.toBeNull();
    expect(portalLinkProblem("https://billing.stripe.com.evil.test/p")).not.toBeNull();
    expect(portalLinkProblem("https://billing.stripe.com/")).not.toBeNull();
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
    expect(ukMobileShown("447700900123")).toBe("07700 900123");
    expect(ukMobile(ukMobileShown("447700900123"))).toBe("447700900123");
    expect(whatsAppLink("07700900123", "Jamie")).toBe("https://wa.me/447700900123?text=Hi%20Rhys%2C%20it's%20Jamie.");
  });
});
