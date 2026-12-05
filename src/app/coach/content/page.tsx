import { CoachContent } from "@/components/coach/CoachContent";

export const metadata = { title: "Content" };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return <CoachContent tab={tab === "demos" ? "demos" : "library"} />;
}
