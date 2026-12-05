import { FromRhysPage } from "@/components/client/FromRhysPage";

export const metadata = { title: "From Rhys" };

export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams;
  return <FromRhysPage open={typeof open === "string" ? open : undefined} />;
}
