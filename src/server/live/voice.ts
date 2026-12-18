import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { newToken, isUuid } from "../crypto";
import { asUser, one, type Who } from "../db";
import { fileFor } from "./media";

const location = (key:string) => fileFor(key) + ".voice";

export async function prepareNote(blob:Blob, id:string) {
  if (!(blob instanceof Blob) || blob.size < 12 || blob.size > 750000) return null;
  const bytes = Buffer.from(await blob.arrayBuffer());
  const type = bytes.subarray(4,8).toString() === "ftyp" ? "audio/mp4"
    : bytes.readUInt32BE() === 0x1a45dfa3 ? "audio/webm"
    : bytes.subarray(0,4).toString() === "OggS" ? "audio/ogg" : null;
  if (!type || blob.type.split(";")[0] !== type) return null;
  const key = newToken();
  const file = location(key);
  let saved = false;
  return {
    ref: {id,key,type},
    async write() {
      await mkdir(path.dirname(file), {recursive:true});
      await writeFile(file,bytes,{flag:"wx",mode:0o600});
      saved = true;
    },
    async discard() { if (saved) await rm(file,{force:true}); }
  };
}

export async function readNote(who:Who,id:string) {
  if (!isUuid(id)) return null;
  const row = await asUser(who,c => one<{voice:{key:string;type:string;id:string}|null}>(c,
    "select reply_extras->'voice' as voice from checkin where id=$1 and coach_reply is not null", [id]));
  const note = row?.voice;
  if (!note || note.id !== id || !["audio/mp4","audio/ogg","audio/webm"].includes(note.type)) return null;
  const bytes = await readFile(location(note.key)).catch(()=>null);
  return bytes && {bytes,type:note.type};
}
