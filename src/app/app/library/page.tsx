import { LibraryView } from "@/components/client/LibraryView";
import { requireClient } from "@/server/auth";
import { myLibrary } from "@/server/live/library";

export const metadata = { title: "Library" };

export default async function Page() {
  const s = await requireClient();
  const items = await myLibrary({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LibraryView items={items} hydrated live />;
}
