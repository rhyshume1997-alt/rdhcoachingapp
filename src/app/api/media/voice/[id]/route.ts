import { getSession } from "@/server/auth";
import { readNote } from "@/server/live/voice";

export async function GET(req:Request, {params}:{params:Promise<{id:string}>}) {
  const session = await getSession();
  const note = session && await readNote(session,(await params).id);
  if (!note) return new Response(null,{status:404});
  const size = note.bytes.length;
  const range = req.headers.get("range");
  const match = range?.match(/^bytes=(\d*)-(\d*)$/);
  const start = match?.[1] ? Number(match[1]) : match?.[2] ? Math.max(0,size-Number(match[2])) : 0;
  const end = match?.[1] && match[2] ? Math.min(Number(match[2]),size-1) : size-1;
  const headers = new Headers({
    "content-type":note.type,"accept-ranges":"bytes","cache-control":"private, no-store",
    "x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox",
  });
  if (range && ((!match?.[1] && !match?.[2]) || start>end)) {
    headers.set("content-range","bytes */"+size);
    return new Response(null,{status:416,headers});
  }
  if (range) headers.set("content-range","bytes "+start+"-"+end+"/"+size);
  headers.set("content-length", String(end-start+1));
  return new Response(new Uint8Array(note.bytes.subarray(start,end+1)),{headers,status:range?206:200});
}
