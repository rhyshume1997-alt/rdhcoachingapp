import { I } from "@/components/client/icons";

export type NavIcon = (p: { size?: number }) => React.ReactNode;

/**
 * Everything Rhys sets once and changes now and then. The Set up page (/rhys/set-up) shows these as
 * tiles, the rail lights "Set up" on any of them, and each one has "‹ Set up" at the top left.
 */
export const SETUP_PAGES: { href: string; name: string; line: string; icon: NavIcon }[] = [
  { href: "/rhys/setup", name: "Questions & habits", line: "The check-in questions and daily habits for each tier.", icon: I.checklist },
  { href: "/rhys/moving-up", name: "Moving up", line: "The rules for earning the next tier, and whether the app moves people on its own.", icon: I.flag },
  { href: "/rhys/templates", name: "Programme templates", line: "Programmes and food targets you can give to anyone.", icon: I.stack },
  { href: "/rhys/exercises", name: "Exercises", line: "Your exercise list, with names, cues and demo videos.", icon: I.train },
  { href: "/rhys/library", name: "Library", line: "Guides and videos clients can read and watch.", icon: I.book },
  { href: "/rhys/automations", name: "Reminders", line: "What goes out on its own, when, and the words.", icon: I.bell },
  { href: "/rhys/updates", name: "Announcements", line: "News and PDFs for everyone, a tier or one person.", icon: I.megaphone },
  { href: "/rhys/proof", name: "Reviews & wins", line: "Ask for a few words or a review, and use the wins they say yes to.", icon: I.star },
  { href: "/rhys/photos", name: "Photos", line: "Your own photos for the welcome, From Rhys and the group page.", icon: I.star },
  { href: "/rhys/volume", name: "Weekly sets per muscle", line: "The set ranges behind the marker in the programme editor.", icon: I.layers },
  { href: "/rhys/payments", name: "Payments", line: "Each client's price and Stripe link, and who's given notice.", icon: I.calc },
  { href: "/rhys/settings", name: "Settings", line: "Your own colour, and light or dark.", icon: I.sliders },
];

/** the back link every one of those pages has */
export const BACK_TO_SETUP = { href: "/rhys/set-up", label: "Set up" };
