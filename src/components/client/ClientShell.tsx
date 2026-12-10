"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { I } from "./icons";
import { uiCssVars } from "@/lib/motion/tokens";
import "./client.css";

const tabs = [
  { id: "today", label: "Today", href: "/client", icon: I.today },
  { id: "train", label: "Train", href: "/client/workout", icon: I.train },
  { id: "food", label: "Food", href: "/client/food", icon: I.food },
  { id: "progress", label: "Progress", href: "/client/progress", icon: I.progress },
  { id: "coach", label: "Coach", href: "/client/coach", icon: I.chat },
] as const;

/** The live app's tabs: only what's real so far. */
const liveTabs = [
  { id: "today", label: "Today", href: "/app", icon: I.today },
  { id: "train", label: "Train", href: "/app/train", icon: I.train },
  { id: "food", label: "Food", href: "/app/food", icon: I.food },
  { id: "progress", label: "Progress", href: "/app/progress", icon: I.progress },
  { id: "coach", label: "Check-in", href: "/app/check-in", icon: I.note },
] as const;

export function ClientShell({ active, children, hideTabs = false, live = false }: { active: (typeof tabs)[number]["id"]; children: ReactNode; hideTabs?: boolean; live?: boolean }) {
  return (
    <div className="app" style={hideTabs ? { ...uiCssVars, paddingBottom: 0 } : uiCssVars}>
      {children}
      {!hideTabs && (
        <nav className="tabbar" aria-label="Main">
          {(live ? liveTabs : tabs).map((t) => (
            <Link key={t.id} href={t.href} className="tab" data-tour={`tab-${t.id}`} aria-current={t.id === active ? "page" : undefined}>
              <t.icon size={22} />
              {t.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Prototype only: jump between screens and states. Hidden below 1100px wide. */
export function ProtoBar({ items }: { items: { href: string; label: string; current?: boolean }[] }) {
  return (
    <div className="proto-bar" aria-label="Prototype navigation">
      <div className="pt">Prototype · synthetic data</div>
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.current ? "true" : undefined}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}
