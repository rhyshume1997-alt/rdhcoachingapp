"use client";

import { createDemoStore } from "./demo-store";
import type { Invoice, Referral, ReferralOffer, Subscription } from "@/domain/business/billing";

/**
 * PROTOTYPE ONLY. Synthetic plans and payments. No Stripe account is connected and nothing is
 * charged. Prices are placeholders for Rhys to set. Phase 1: Stripe holds the money and card/bank
 * details; our tables only mirror ids and statuses from Stripe webhooks (db/schema.sql).
 */
export interface BusinessState {
  prices: Record<string, number>;
  paymentLinks: Record<string, string>;
  subs: Subscription[];
  invoices: Invoice[];
  offer: ReferralOffer;
  referrals: Referral[];
  /** Rhys's WhatsApp number. Synthetic: 07700 900xxx is Ofcom's drama range. */
  whatsapp: string;
  whatsappOn: boolean;
}

const card = (last4: string) => ({ kind: "card" as const, brand: "Visa", last4 });
const bacs = (last4: string) => ({ kind: "bacs" as const, last4 });

export const INITIAL_BUSINESS: BusinessState = {
  prices: { tier_1: 9900, tier_2: 14900, tier_3: 19900, tier_4: 19900, tier_5: 24900, tier_6: 39900 },
  paymentLinks: {},
  subs: [
    { clientId: "c1", tierId: "tier_2", amountPence: 14900, nextPaymentOn: "2026-12-14", startedOn: "2025-09-08", method: card("4242"), status: "active" },
    { clientId: "c2", tierId: "tier_2", amountPence: 14900, nextPaymentOn: "2026-12-05", startedOn: "2026-10-05", method: card("0341"), status: "past_due" },
    { clientId: "c3", tierId: "tier_5", amountPence: 24900, nextPaymentOn: "2026-12-20", startedOn: "2026-08-24", method: bacs("6789"), status: "active" },
    { clientId: "c4", tierId: "tier_1", amountPence: 9900, nextPaymentOn: "2026-12-11", startedOn: "2026-10-27", method: card("1881"), status: "ending", endsOn: "2026-12-11", noticeGivenOn: "2026-12-02", endReason: "Life's too busy" },
    { clientId: "c5", tierId: "tier_3", amountPence: 19900, nextPaymentOn: "2026-12-29", startedOn: "2026-11-09", method: bacs("2210"), status: "active" },
    { clientId: "c6", tierId: "tier_2", amountPence: 14900, nextPaymentOn: "2027-01-02", startedOn: "2026-06-02", method: card("5005"), status: "paused" },
    { clientId: "c7", tierId: "tier_6", amountPence: 39900, nextPaymentOn: "2026-12-18", startedOn: "2026-05-18", method: card("7070"), status: "active" },
    { clientId: "c9", tierId: "tier_3", amountPence: 19900, nextPaymentOn: "2026-12-22", startedOn: "2026-09-22", method: bacs("3131"), status: "active" },
  ],
  invoices: [
    { id: "in_c1_11", clientId: "c1", date: "2026-11-14", amountPence: 14900, status: "paid" },
    { id: "in_c1_10", clientId: "c1", date: "2026-10-14", amountPence: 14900, status: "paid" },
    { id: "in_c1_09", clientId: "c1", date: "2026-09-14", amountPence: 14900, status: "paid" },
  ],
  offer: { on: true, friendPercentOff: 25, referrerPercentOff: 25 },
  referrals: [
    { id: "rf1", referrerId: "c1", status: "rewarded", joinedOn: "2026-09-30", paidOn: "2026-09-30" },
    { id: "rf2", referrerId: "c1", status: "joined", joinedOn: "2026-12-03" },
    { id: "rf3", referrerId: "c7", status: "paid", joinedOn: "2026-11-28", paidOn: "2026-11-28" },
  ],
  whatsapp: "07700 900123",
  whatsappOn: true,
};

const store = createDemoStore<BusinessState>("rdh:demo:business:v1", INITIAL_BUSINESS);
export const useBusiness = store.useStore;
export const resetBusiness = store.reset;
