"use client";

import Dexie, { type Table } from "dexie";
import type { FromRhys } from "@/domain/coaching/broadcasts";
import { createDemoStore } from "./demo-store";
import { DEFAULT_FROM_RHYS, DEMO_PDFS } from "./from-rhys";
import { makeDemoPdf } from "./demo-pdf";

/**
 * PROTOTYPE ONLY. Announcements, file details and wins in localStorage; the PDFs themselves in
 * IndexedDB (too big for localStorage). Phase 1: Postgres tables with RLS, PDFs in the private
 * R2 bucket served through short-lived signed URLs.
 */
const store = createDemoStore<FromRhys>("rdh:demo:from-rhys:v1", DEFAULT_FROM_RHYS);
export const FROM_RHYS_KEY = store.key;
export const useFromRhys = store.useStore;
export const resetFromRhys = store.reset;

/** Which announcements the demo client has opened (client side). */
const readStore = createDemoStore<string[]>("rdh:demo:read:v1", []);
export const useReadIds = readStore.useStore;
export const READ_KEY = readStore.key;

class FileDB extends Dexie {
  blobs!: Table<{ id: string; bytes: ArrayBuffer }, string>;
  constructor() {
    super("rdh-demo-files");
    this.version(1).stores({ blobs: "id" });
  }
}
let db: FileDB | null = null;
const files = () => (db ??= new FileDB());

export async function putPdf(id: string, bytes: ArrayBuffer) {
  await files().blobs.put({ id, bytes });
}

export async function deletePdf(id: string) {
  await files().blobs.delete(id);
}

/** The PDF's bytes. Demo files are built on first open. */
export async function getPdf(id: string): Promise<ArrayBuffer | null> {
  const row = await files().blobs.get(id);
  if (row) return row.bytes;
  const demo = DEMO_PDFS[id];
  if (!demo) return null;
  const u8 = makeDemoPdf(demo.title, demo.lines);
  const bytes = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
  await putPdf(id, bytes);
  return bytes;
}

/** Size of a demo PDF, for the list before it's ever been opened. */
export const demoPdfSize = (id: string) => (DEMO_PDFS[id] ? makeDemoPdf(DEMO_PDFS[id]!.title, DEMO_PDFS[id]!.lines).byteLength : 0);

/**
 * Open a PDF in the phone's own viewer. It opens as a PDF from a blob, never as a page on our
 * site, so nothing in the file can run in the app.
 */
export async function openPdf(id: string, w: Window | null) {
  const bytes = await getPdf(id);
  if (!bytes) { w?.close(); return false; }
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  if (w) w.location.href = url; else window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
