import { describe, expect, it } from "vitest";
import { importInputProblem, previewClientCsv, readDate, readKg, toImport } from "../coaching/client-import";

const TODAY = "2026-12-10";
const SHEET = [
  "first_name,last_name,email,phone,date_of_birth,client_since,package,checkin_day,start_kg,current_kg,check",
  "Jamie,Rivers,Jamie.Rivers@example.test,07000 000001,1994-03-01,2026-06-19,Hybrid Coaching,Sun,92.4,88.1,",
  "Sam,Okafor,sam@example.test,,1990-01-02,24/08/2025,Online Coaching,Wed,13.6,13.2,Stone",
  "Priya,Shah,priya@example.test,,,Aug 24 2025,Online Coaching,Mon,70,186,",
  "Alex,Moore,jamie.rivers@example.test,,,,Hybrid Coaching,Sun,,,",
  "Lee,Park,not-an-email,,,,,,,,",
  "Robin,Hale,robin@example.test,,2031-01-01,2025-13-40,,Sun,80,,",
  "Old,Client,old@example.test,,,,Hybrid Coaching,,,,",
].join("\n");

describe("bringing clients across", () => {
  const p = previewClientCsv(SHEET, ["OLD@example.test"], TODAY);
  const row = (name: string) => p.rows.find((r) => r.name === name)!;

  it("reads names, emails, dates and kg, and lists the packages", () => {
    expect(p.problem).toBeUndefined();
    expect(row("Jamie Rivers")).toMatchObject({ action: "add", email: "jamie.rivers@example.test", startedOn: "2026-06-19", dob: "1994-03-01", startKg: 92.4, currentKg: 88.1, warnings: [] });
    expect(p.packages).toEqual(["", "Hybrid Coaching", "Online Coaching"]);
    expect(p.ignoredColumns).toEqual(["phone", "checkin_day", "check"]);
  });

  it("leaves out weights that aren't kg rather than converting them", () => {
    const sam = row("Sam Okafor");
    expect(sam).toMatchObject({ action: "add", startedOn: "2025-08-24", startKg: null, currentKg: null });
    expect(sam.warnings).toHaveLength(2);
    const priya = row("Priya Shah");
    expect(priya).toMatchObject({ startedOn: "2025-08-24", startKg: 70, currentKg: null });
  });

  it("refuses bad emails and the same email twice, and skips people already there", () => {
    expect(row("Alex Moore")).toMatchObject({ action: "skip" });
    expect(row("Alex Moore").problems[0]).toMatch(/line 2/);
    expect(row("Lee Park")).toMatchObject({ action: "skip" });
    expect(row("Old Client")).toMatchObject({ action: "exists" });
  });

  it("drops dates it can't read or that are in the future, and a start weight with no date", () => {
    const r = row("Robin Hale");
    expect(r).toMatchObject({ action: "add", dob: null, startedOn: null, startKg: null });
    expect(r.warnings.join(" ")).toMatch(/future/);
    expect(r.warnings.join(" ")).toMatch(/no start date/);
  });

  it("sends each package's tier with the ticked rows", () => {
    const out = toImport(p.rows, { "Hybrid Coaching": "tier-h", "Online Coaching": null });
    expect(out.map((x) => x.name)).toEqual(["Jamie Rivers", "Sam Okafor", "Priya Shah", "Robin Hale"]);
    // the app calls them by their first name; the full name goes along with it
    expect(out.map((x) => x.first)).toEqual(["Jamie", "Sam", "Priya", "Robin"]);
    expect(out[0]!.tierId).toBe("tier-h");
    expect(out[1]!.tierId).toBeNull();
    for (const x of out) expect(importInputProblem(x, TODAY)).toBeNull();
  });

  it("checks again on the server", () => {
    const ok = { name: "Jamie", email: "j@example.test", tierId: null, startedOn: "2026-01-01", dob: null, startKg: 80, currentKg: 79 };
    expect(importInputProblem(ok, TODAY)).toBeNull();
    expect(importInputProblem({ ...ok, currentKg: 13 }, TODAY)).toMatch(/kg/);
    expect(importInputProblem({ ...ok, startedOn: "2027-01-01" }, TODAY)).toMatch(/date/);
    expect(importInputProblem({ ...ok, startedOn: null }, TODAY)).toMatch(/start date/);
    expect(importInputProblem({ ...ok, email: "nope" }, TODAY)).toMatch(/email/);
  });

  it("takes the first name from a Name column, or keeps a two-word First name", () => {
    const one = previewClientCsv("Name,Email\nJo Anne  Smith,jo@example.test", [], TODAY).rows[0]!;
    expect(one).toMatchObject({ name: "Jo Anne Smith", first: "Jo" });
    const two = previewClientCsv("First name,Last name,Email\nMary Jane,Watson,mj@example.test", [], TODAY).rows[0]!;
    expect(two).toMatchObject({ name: "Mary Jane Watson", first: "Mary Jane" });
  });

  it("needs an email and a name column", () => {
    expect(previewClientCsv("Name,Package\nJamie,Hybrid", [], TODAY).problem).toMatch(/Email/);
    expect(previewClientCsv("Email\nj@example.test", [], TODAY).problem).toMatch(/name/);
    expect(previewClientCsv("", [], TODAY).problem).toMatch(/empty/);
  });

  it("reads dates in UK order and never guesses", () => {
    expect(readDate("01/02/2025")).toBe("2025-02-01");
    expect(readDate("2025-02-30")).toBeNull();
    expect(readDate("Feb 1, 2025")).toBe("2025-02-01");
    expect(readDate("1 February 2025")).toBe("2025-02-01");
    expect(readDate("yesterday")).toBeNull();
    expect(readKg("80,5 kg")).toBe(80.5);
    expect(readKg("12")).toBeNull();
  });
});
