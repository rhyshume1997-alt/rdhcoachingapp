import { describe, expect, it } from "vitest";
import { base32, checkTotp, codeHash, hashPassword, newCode, normaliseCode, passwordProblem, totpAt, uuidFrom, verifyPassword, isUuid } from "../crypto";

describe("authenticator codes (RFC 6238 test vector)", () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890", 8 digits there; 6 digits is the last 6
  const secret = Buffer.from("12345678901234567890");
  it("matches the published values", () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpAt(secret, Math.floor(1234567890 / 30))).toBe("005924");
  });
  it("accepts one step of drift, and never the same step twice", () => {
    const now = 1_800_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(checkTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(checkTotp(secret, totpAt(secret, step - 2), now)).toBeNull();
    expect(checkTotp(secret, totpAt(secret, step), now, step)).toBeNull();
    expect(checkTotp(secret, "12345", now)).toBeNull();
  });
  it("base32 encodes the secret for the app", () => {
    expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
  });
});

describe("passwords", () => {
  it("hash and verify, and a wrong one fails", async () => {
    const h = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("correct horse batterY", h)).toBe(false);
    expect(await verifyPassword("x", "nonsense")).toBe(false);
  });
  it("asks for length, not symbols", () => {
    expect(passwordProblem("short")).toMatch(/12/);
    expect(passwordProblem("aaaaaaaaaaaaaa")).toMatch(/repeated/);
    expect(passwordProblem("three plain words")).toBeNull();
  });
});

describe("sign-in codes", () => {
  it("are 8 characters with a dash and forgive typing", () => {
    const c = newCode();
    expect(c).toMatch(/^[3-9A-Y]{4}-[3-9A-Y]{4}$/);
    expect(normaliseCode(c.toLowerCase().replace("-", " "))).toBe(c);
    expect(codeHash(c).equals(codeHash(c.replace("-", "")))).toBe(true);
  });
});

describe("stable ids", () => {
  it("the same text always gives the same uuid", () => {
    const a = uuidFrom("s1:ex#0");
    expect(isUuid(a)).toBe(true);
    expect(uuidFrom("s1:ex#0")).toBe(a);
    expect(uuidFrom("s1:ex#1")).not.toBe(a);
  });
});
