import type { ReactNode } from "react";

/** Which part of the rail a page sits in. Shown above the title on Rhys's top-level pages. */
export const DAILY = "Day to day";
export const SETUP = "Setup";

/**
 * The one header Rhys's pages use: an eyebrow (the rail group, or a breadcrumb on a client's
 * pages), the title (matching the rail), one line under it, and one slot on the right for the
 * page's main action.
 */
export function PageHead({ eyebrow, title, sub, action }: { eyebrow: ReactNode; title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mh">
      <div>
        <div className="label">{eyebrow}</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {action && <div className="mh-act">{action}</div>}
    </div>
  );
}
