import { afterEach, describe, expect, it } from "vitest";
import { inviteEmail, sendEmail, signInEmail } from "../email";

const ok = async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 });

describe("email", () => {
  afterEach(() => { delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM; });

  it("sends nothing without a key", async () => {
    let called = false;
    const r = await sendEmail(signInEmail("https://x.test/signin/link/abc", "k1", "a@b.test"), async () => { called = true; return ok(); });
    expect(r).toEqual({ ok: false, reason: "not configured" });
    expect(called).toBe(false);
  });

  it("posts to Resend with the key and an idempotency key", async () => {
    process.env.RESEND_API_KEY = "re_dummy";
    process.env.EMAIL_FROM = "RDH <app@x.test>";
    let seen: { url: string; init: RequestInit } | null = null;
    const r = await sendEmail(inviteEmail("Sam Jones", "https://x.test/invite/T", "invite:abc", "sam@x.test"), async (url, init) => { seen = { url: String(url), init: init! }; return ok(); });
    expect(r).toEqual({ ok: true, id: "em_1" });
    expect(seen!.url).toBe("https://api.resend.com/emails");
    const h = seen!.init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer re_dummy");
    expect(h["Idempotency-Key"]).toBe("invite:abc");
    const body = JSON.parse(String(seen!.init.body));
    expect(body.from).toBe("RDH <app@x.test>");
    expect(body.to).toEqual(["sam@x.test"]);
    expect(body.text).toContain("Hi Sam,");
    expect(body.text).toContain("https://x.test/invite/T");
  });

  it("reports refusals and outages without echoing the address", async () => {
    process.env.RESEND_API_KEY = "re_dummy";
    process.env.EMAIL_FROM = "RDH <app@x.test>";
    const e = signInEmail("https://x.test/l", "k", "who@x.test");
    const refused = await sendEmail(e, async () => new Response(JSON.stringify({ name: "validation_error", message: "who@x.test is bad" }), { status: 422 }));
    expect(refused).toEqual({ ok: false, reason: "refused", detail: "422 validation_error" });
    const down = await sendEmail(e, async () => { throw new TypeError("fetch failed"); });
    expect(down).toMatchObject({ ok: false, reason: "unreachable" });
    expect((await sendEmail({ ...e, to: "not an address" }, ok)).ok).toBe(false);
  });

  it("escapes names and links in the HTML", () => {
    const m = inviteEmail("<b>Al</b>", 'https://x.test/invite/"q"', "k", "a@x.test");
    expect(m.html).not.toContain("<b>Al</b>");
    expect(m.html).toContain("&lt;b&gt;Al&lt;/b&gt;");
    expect(m.html).not.toContain('"q"');
  });
});
