"use client";

import { useEffect, useState } from "react";

/**
 * A row of links to the sections of a long page, stuck to the top while it scrolls. On a phone it
 * scrolls sideways. Some sections draw nothing when there's nothing in them; their links are left
 * out once the page has loaded, so every link goes somewhere. Plain anchor links: the jump is the
 * browser's own, with no animation.
 */
export function JumpMenu({ items, label }: { items: { id: string; label: string }[]; label: string }) {
  const [missing, setMissing] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const gone = items.filter((i) => !document.getElementById(i.id)?.childElementCount).map((i) => i.id);
    setMissing((m) => (m.size === gone.length && gone.every((x) => m.has(x)) ? m : new Set(gone)));
  }, [items]);
  return (
    <nav className="lv-jump" aria-label={label}>
      {items.filter((i) => !missing.has(i.id)).map((i) => <a key={i.id} href={`#${i.id}`}>{i.label}</a>)}
    </nav>
  );
}
