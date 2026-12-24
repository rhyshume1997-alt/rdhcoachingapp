import "server-only";
import { ukMobile } from "@/domain/business/billing";
import { asUser, one, type Who } from "../db";

/** Rhys's WhatsApp number and whether clients get a link to it. Clients read only their own coach's row (RLS). */
export interface WhatsAppContact { number: string | null; on: boolean }

export async function whatsappContact(coach: Who): Promise<WhatsAppContact> {
  return asUser(coach, async (c) => (await one<WhatsAppContact>(c, `select whatsapp "number", whatsapp_on and whatsapp is not null "on" from coach_contact where coach_id = $1`, [coach.userId])) ?? { number: null, on: false });
}

/** A UK mobile in any common format. An empty number takes it off, and the link goes with it. */
export async function saveWhatsappContact(coach: Who, raw: string, on: boolean): Promise<{ ok: true; saved: WhatsAppContact } | { ok: false; error: string }> {
  const typed = String(raw ?? "").trim().slice(0, 40), number = typed ? ukMobile(typed) : null;
  if (typed && !number) return { ok: false, error: "That isn't a UK mobile. It should start 07 and have 11 digits." };
  if (!number && on) return { ok: false, error: "Add your number first." };
  const saved = { number, on: on && !!number };
  await asUser(coach, (c) => c.query(`
    insert into coach_contact (coach_id, whatsapp, whatsapp_on) values ($1, $2, $3)
    on conflict (coach_id) do update set whatsapp = excluded.whatsapp, whatsapp_on = excluded.whatsapp_on`, [coach.userId, saved.number, saved.on]));
  return { ok: true, saved };
}
