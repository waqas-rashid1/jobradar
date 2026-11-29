import { describe, expect, it } from "vitest";
import { toPayload } from "@/lib/storage/server-db";

describe("toPayload (what gets stored in the jobs table)", () => {
  it("replaces unpaired surrogates and NULs that Postgres JSON would reject", () => {
    const cut = "Great role 🚀".slice(0, "Great role ".length + 1); // cuts the emoji in half
    const out = toPayload({ description: cut, title: "a\u0000b" });
    expect(out).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i);
    expect(out).not.toContain("\\u0000");
    const back = JSON.parse(out);
    expect(back.title).toBe("ab");
    expect(back.description.startsWith("Great role ")).toBe(true);
  });

  it("leaves ordinary text and complete emoji alone", () => {
    const value = { a: "Data Annotator – São Paulo 🚀", n: 3, list: ["x"], nested: { ok: true } };
    expect(JSON.parse(toPayload(value))).toEqual(value);
  });
});
