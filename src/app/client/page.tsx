import { ClientHome, type HomeState } from "@/components/client/ClientHome";

export const metadata = { title: "Today" };

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string; tour?: string }> }) {
  const { state, tour } = await searchParams;
  const s: HomeState = state === "done" || state === "rest" || state === "behind" ? state : "training";
  return <ClientHome state={s} tour={tour === "replay" ? "replay" : tour === "1"} />;
}
