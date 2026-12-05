"use client";

import type { BookingSetup, Hours } from "@/domain/coaching/booking";
import { createDemoStore } from "./demo-store";

/**
 * PROTOTYPE ONLY. Rhys's hours, session types, greyed-out times and bookings, in localStorage.
 * Phase 1: session_type, coach_hours, coach_block and booking tables. Clients get other people's
 * bookings only as busy times from a security definer function, never with names (db/schema.sql).
 */
const weekday = (from: string, to: string): Hours[] => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, from, to }));

export const INITIAL_BOOKING: BookingSetup = {
  types: [
    { id: "pt", name: "PT session", minutes: 60, where: "The gym", noticeHours: 12, cancelHours: 24, perWeek: 2, tierIds: [], on: true },
    { id: "call", name: "Video call", minutes: 20, where: "Video call (link in the app)", noticeHours: 4, cancelHours: 4, perWeek: 1, tierIds: [], on: true },
  ],
  hours: [...weekday("06:00", "10:00"), ...weekday("16:00", "20:00"), { weekday: 6, from: "08:00", to: "12:00" }],
  blocks: [
    { id: "bl1", date: "2026-12-09", from: "16:00", to: "20:00", note: "Dentist" },
    { id: "bl2", date: "2026-12-11", note: "Course in Edinburgh" },
  ],
  bookings: [
    { id: "bk1", clientId: "c1", typeId: "pt", date: "2026-12-08", start: "18:00", minutes: 60, status: "booked" },
    { id: "bk2", clientId: "c4", typeId: "pt", date: "2026-12-07", start: "06:00", minutes: 60, status: "booked" },
    { id: "bk3", clientId: "c4", typeId: "pt", date: "2026-12-07", start: "07:00", minutes: 60, status: "booked" },
    { id: "bk4", clientId: "c9", typeId: "pt", date: "2026-12-07", start: "17:00", minutes: 60, status: "booked" },
    { id: "bk5", clientId: "c5", typeId: "pt", date: "2026-12-08", start: "06:00", minutes: 60, status: "booked" },
    { id: "bk6", clientId: "c7", typeId: "pt", date: "2026-12-08", start: "17:00", minutes: 60, status: "booked" },
    { id: "bk7", clientId: "c11", typeId: "call", date: "2026-12-10", start: "08:00", minutes: 20, status: "booked" },
    { id: "bk8", clientId: "c6", typeId: "pt", date: "2026-12-10", start: "18:00", minutes: 60, status: "booked" },
    { id: "bk9", clientId: "c3", typeId: "pt", date: "2026-12-12", start: "09:00", minutes: 60, status: "booked" },
  ],
};

const store = createDemoStore<BookingSetup>("rdh:demo:booking:v1", INITIAL_BOOKING);
export const useBooking = store.useStore;
export const resetBooking = store.reset;
export const BOOKING_KEY = store.key;
