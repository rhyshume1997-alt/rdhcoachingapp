import { requireCoach } from "@/server/auth";
import "@/components/coach/coach.css";
import "@/components/live/rhys.css";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireCoach();
  return children;
}
