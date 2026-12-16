import { describe, expect, it } from "vitest";
import { photoProblem, sniffPhoto } from "../media/brand-photo";

describe("sniffPhoto", () => {
  it("knows JPEG, PNG and WebP by their first bytes and refuses the rest", () => {
    expect(sniffPhoto(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffPhoto(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(sniffPhoto(new TextEncoder().encode("RIFF1234WEBPVP8 "))).toBe("webp");
    expect(sniffPhoto(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(sniffPhoto(new TextEncoder().encode("<svg xmlns"))).toBeNull();
    expect(sniffPhoto(new Uint8Array())).toBeNull();
  });
});

describe("photoProblem", () => {
  const ok = { slot: "group", alt: "Three kettlebells", hasPeople: false, peopleOk: false };
  it("accepts a photo with no people, or people who've said yes", () => {
    expect(photoProblem(ok)).toBeNull();
    expect(photoProblem({ ...ok, hasPeople: true, peopleOk: true })).toBeNull();
  });
  it("refuses people without a yes, a bad slot and a long description", () => {
    expect(photoProblem({ ...ok, hasPeople: true, peopleOk: false })).toMatch(/said yes/);
    expect(photoProblem({ ...ok, slot: "login" })).toMatch(/where/);
    expect(photoProblem({ ...ok, alt: "x".repeat(141) })).toMatch(/140/);
  });
});
