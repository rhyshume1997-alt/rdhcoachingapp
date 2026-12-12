import { I } from "./icons";

export type NavIcon = (p: { size?: number }) => React.ReactNode;
export type MoreItem = { href: string; title: string; sub: string; icon: NavIcon; group: "coaching" | "you" | "account" };

/**
 * Everything that isn't one of the five tabs. The More tab lists these as big rows, and on a laptop
 * the side nav lists them under the tabs, in the same order.
 */
export const LIVE_MORE: MoreItem[] = [
  { href: "/app/check-in", title: "Weekly check-in", sub: "Tell Rhys how your week went", icon: I.clipboard, group: "coaching" },
  { href: "/app/book", title: "Book a session", sub: "Pick a time with Rhys", icon: I.calClock, group: "coaching" },
  { href: "/app/from-rhys", title: "From Rhys", sub: "News, files and wins from Rhys", icon: I.mail, group: "coaching" },
  { href: "/app/goals", title: "Goals", sub: "Where you're heading", icon: I.flag, group: "you" },
  { href: "/app/team", title: "Team wins", sub: "Wins people chose to share", icon: I.trophy, group: "you" },
  { href: "/app/library", title: "Library", sub: "Guides and videos from Rhys", icon: I.book, group: "coaching" },
  { href: "/app/reminders", title: "Reminders", sub: "What Rhys sends you, and when", icon: I.bell, group: "you" },
  { href: "/app/payments", title: "Payments", sub: "Your plan and card details", icon: I.calc, group: "account" },
  { href: "/app/account", title: "Your account", sub: "Colour, sign-in and your data", icon: I.user, group: "account" },
];

/** the demo's More: the same idea over the prototype's pages */
export const DEMO_MORE: MoreItem[] = [
  { href: "/client/check-in", title: "Weekly check-in", sub: "Tell Rhys how your week went", icon: I.clipboard, group: "coaching" },
  { href: "/client/book", title: "Book a session", sub: "See Rhys's free slots", icon: I.calClock, group: "coaching" },
  { href: "/client/coach", title: "From Rhys", sub: "News, files and wins from Rhys", icon: I.mail, group: "coaching" },
  { href: "/client/message", title: "Message Rhys", sub: "In the app, or WhatsApp", icon: I.chat, group: "coaching" },
  { href: "/client/exercises", title: "Exercises", sub: "How to do each one", icon: I.train, group: "coaching" },
  { href: "/client/library", title: "Library", sub: "Guides and videos from Rhys", icon: I.book, group: "coaching" },
  { href: "/client/goals", title: "Your goals", sub: "And the route to each", icon: I.flag, group: "you" },
  { href: "/client/cardio", title: "Log cardio", sub: "Anything outside your plan", icon: I.timer, group: "you" },
  { href: "/client/roadmap", title: "Roadmap", sub: "Your phases with Rhys", icon: I.progress, group: "you" },
  { href: "/client/reminders", title: "Reminders", sub: "What Rhys sends you", icon: I.bell, group: "you" },
  { href: "/client/billing", title: "Plan & payments", sub: "Card, bank details, invoices", icon: I.calc, group: "account" },
  { href: "/client/refer", title: "Bring a friend", sub: "They get money off", icon: I.people, group: "account" },
];
