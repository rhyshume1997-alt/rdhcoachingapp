import { DEFAULT_ACCENT, ACCENT_DEFS, contrast, isPalette, luminance, over, type Accent, type Palette } from "./accents";

export const MIDNIGHT_CHERRY: Palette = "p-290F1C-F5F1ED-FFBF36";
const cobalt: readonly [string, Palette][] = [
  ["Cobalt & Platinum", "p-080B11-D2D9E5-194DE4"],
  ["Cobalt & Glacier", "p-080B11-57E1FF-194DE4"],
  ["Cobalt & Orchid", "p-080B11-ED83FA-194DE4"],
  ["Cobalt & Tangerine", "p-080B11-FF861F-194DE4"],
  ["Cobalt & Apricot", "p-080B11-FFBE91-194DE4"],
  ["Cobalt & Coral", "p-080B11-FF6576-194DE4"],
  ["Cobalt & Lime", "p-080B11-C1FC48-194DE4"],
];

// A preset and a hand-edited copy share the same three validated sRGB values.
export const templates: readonly [string, Palette][] = [
  ["Cypress & Brass", DEFAULT_ACCENT],
  ["Royal Purple & Platinum", "p-080B11-D2D9E5-5020AB"],
  ["Obsidian & Sand", "p-111110-1C1B19-D8B888"],
  ["Charcoal & Terracotta", "p-121315-1C1E22-C84B31"],
  ["Pine & Jade", "p-0E1412-17211E-5BB98C"],
  ["Slate Ink & Mineral Blue", "p-101318-191F27-7FA6C4"],
  ["Espresso & Linen", "p-13100E-1E1A17-E5DDD2"],
  ["Basalt & Copper", "p-121213-1C1C1E-C47F5A"],
  ...cobalt,
  ["Midnight Cherry", MIDNIGHT_CHERRY],
  ["Porcelain", "p-131519-CDD1D6-F4F1E9"],
  ["Atlantic", "p-0B1927-355570-79C6FF"],
  ["Clay", "p-241B18-C1A794-F7956F"],
  ["Deep Lavender", "p-332654-C2ACED-C71C4B"],
  ["Deep Obsidian", "p-080D17-214FE0-36FAD0"],
  ["Midnight Plum", "p-201024-44396F-EA86F7"],
  ["Raven Black", "p-101217-B7D6F1-F94738"],
  ["Forest Ink", "p-081F1B-075954-E4F640"],
  ["Slate Grey", "p-27313E-D5DCE2-6929DE"],
];

export function colours(value: Accent): [string, string, string] {
  if (!isPalette(value)) return ["#17191E", "#CED4DF", ACCENT_DEFS[value].light.accent];
  return ["#" + value.slice(2, 8), "#" + value.slice(9, 15), "#" + value.slice(16)];
}

export function paletteName(value: Accent) {
  return isPalette(value) ? templates.find(([, id]) => id === value)?.[0] ?? "Custom colours" : ACCENT_DEFS[value].label;
}

// Only the button face uses the exact accent. Its text, focus ink and tints have
// different contrast requirements. Preserve the signal colours used for reviews.
function readable(seed: string, target: string, surfaces: string[], minimum = 4.5) {
  for (let i = 0; i <= 100; i += 2) {
    const candidate = over(target, i / 100, seed);
    if (surfaces.every(bg => contrast(candidate, bg) >= minimum)) return candidate;
  }
  return target;
}

export function paletteTokens(value: Palette, dark: boolean) {
  const [primary, secondary, action] = colours(value);
  const base = dark ? "#08090B" : "#FFFFFF";
  const royal = value === "p-080B11-D2D9E5-5020AB";
  if (royal || cobalt.some(([, id]) => id === value)) {
    const card = dark ? (royal ? "#17161F" : "#131925") : (royal ? "#F5F4F9" : "#F3F6FC");
    const dim = dark ? (royal ? "#B5B4C6" : "#AAB6CC") : (royal ? "#595768" : "#535E70");
    return {
      bg: dark ? primary : base, "bg-2": card, raise: card,
      "raise-2": dark ? (royal ? "#252332" : "#1E293C") : (royal ? "#ECE9F5" : "#E6EDFC"),
      "raise-3": dark ? (royal ? "#302C42" : "#253552") : (royal ? "#E1DCEF" : "#DBE6FB"),
      stage: dark ? (royal ? "#0E0D14" : "#0C101A") : (royal ? "#EFEFF4" : "#EDF0F7"),
      ink: dark ? "#FFFFFF" : primary,
      muted: dark ? (royal ? secondary : "#CED5E3") : (royal ? "#403E4B" : "#394352"),
      "muted-2": dim, dim, accent: action, "on-accent": "#FFFFFF",
      "accent-ink": dark ? (royal ? "#C7B1FA" : "#96B6FF") : (royal ? action : "#133FCA"),
      "accent-edge": royal ? "#2C1068" : "#0A339D", "accent-hi": royal ? "#451995" : "#103CC7",
      "accent-wash": dark ? (royal ? "#2A1D47" : "#192C5B") : (royal ? "#EEE8FB" : "#E6EEFF"),
      "accent-wash-2": dark ? (royal ? "#372260" : "#203870") : (royal ? "#E5DBF8" : "#D8E5FF"),
      "paper-accent": action, "session-tone": secondary,
    };
  }
  const collection: Partial<Record<Palette, [string, string, string]>> = {
    "p-111110-1C1B19-D8B888": ["#F3F0EA", "#9E9990", "#111110"],
    "p-121315-1C1E22-C84B31": ["#F4F5F7", "#9CA3AF", "#FFFFFF"],
    "p-0E1412-17211E-5BB98C": ["#EFF3F0", "#94A39D", "#0B1210"],
    "p-0F1210-191D1A-C9B38C": ["#F1EFE9", "#989B93", "#101210"],
    "p-101318-191F27-7FA6C4": ["#EEF2F6", "#909BA8", "#0D1217"],
    "p-13100E-1E1A17-E5DDD2": ["#F3EFEA", "#A39A92", "#14110F"],
    "p-121213-1C1C1E-C47F5A": ["#F2F1EE", "#9A9894", "#12100F"],
  };
  const preset = collection[value];
  const cherry = value === MIDNIGHT_CHERRY;
  const ink = dark && preset ? preset[0] : cherry ? (dark ? secondary : primary) : (dark ? "#FAFAFC" : "#18191C");
  // Keep the surface range predictable, even for three identical custom colours.
  const surface = (colour: string, limit: number) => {
    for (let i = 0; i < 100; i += 2) {
      const mixed = over(base, i / 100, colour);
      if (dark ? luminance(mixed) <= limit : luminance(mixed) >= limit) return mixed;
    }
    return base;
  };
  const bg = surface(primary, dark ? .022 : .91);
  const card = dark && preset ? secondary : surface(over(secondary, dark ? (cherry ? .075 : .26) : .16, bg), dark ? .038 : .83);
  const raised = surface(over(secondary, .18, card), dark ? .05 : .79);
  const wash = over(action, dark ? .12 : .1, bg);
  const surfaces = [bg, card, raised, wash];
  const accentInk = readable(action, ink, surfaces);
  const foreground = dark && preset ? preset[2] : contrast(action, "#FFFFFF") >= contrast(action, "#000000") ? "#FFFFFF" : "#000000";
  const muted = readable(dark && preset ? preset[1] : over(ink, .56, bg), ink, surfaces);
  return {
    bg, "bg-2": card, raise: card, "raise-2": raised, "raise-3": raised, stage: card, ink,
    muted: readable(over(ink, .73, bg), ink, surfaces), "muted-2": muted, dim: muted,
    accent: action, "accent-ink": accentInk, "accent-edge": accentInk,
    "accent-hi": over(foreground === "#FFFFFF" ? "#000000" : "#FFFFFF", .07, action),
    "on-accent": foreground, "accent-wash": wash, "accent-wash-2": over(action, .18, bg),
    "paper-accent": readable(action, "#191919", ["#F3EDE3", "#FFFDF9"]),
    "session-tone": secondary,
  };
}

export function paletteCss(value?: Accent) {
  if (!isPalette(value)) return "";
  return [false, true].map(dark => {
    const vars = Object.entries(paletteTokens(value, dark)).map(([k,v]) => "--" + k + ":" + v).join(";");
    return ':root[data-accent="' + value + '"]' + (dark ? '[data-theme="dark"]' : '') + '{' + vars + '}';
  }).join("\n");
}
