import { getSession } from "@/server/auth";
import { readPdf } from "@/server/live/from-rhys";

export const dynamic = "force-dynamic";

/**
 * A PDF from Rhys, for whoever it reaches (RLS decides) and for Rhys. The phone turns it into a
 * blob and opens it in its own PDF viewer; the sandbox CSP stops anything in it running here.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const f = await readPdf(s, id);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.bytes), {
    headers: {
      "content-type": "application/pdf",
      "cache-control": "private, no-store",
      "content-disposition": `inline; filename="${f.fileName.replace(/"/g, "")}"`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
