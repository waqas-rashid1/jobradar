import { describe, expect, it } from "vitest";
import { parseFreshnessFromText, windowForDuration } from "@/lib/freshness";
import { translateNaturalQueryToFilters } from "@/lib/llm/router";

describe("natural-language freshness", () => {
  const cases: [string, string][] = [
    ["posted in the last hour", "lt_1h"],
    ["jobs from the past 24 hours", "lt_24h"],
    ["last 5 minutes", "lt_5m"],
    ["last 30 seconds", "lt_1m"],
    ["< 1 sec", "lt_1s"],
    ["under 10 seconds", "lt_10s"],
    ["less than 15 minutes", "lt_15m"],
    ["3 days ago", "lt_7d"],
    ["today", "lt_24h"],
    ["this week", "lt_7d"],
    ["realtime", "lt_1s"],
    ["last 3 weeks", "custom"],
  ];
  for (const [text, expected] of cases) {
    it(`"${text}" -> ${expected}`, () => {
      expect(parseFreshnessFromText(text)?.window).toBe(expected);
    });
  }

  it("ignores unrelated numbers", () => {
    expect(parseFreshnessFromText("5 years experience analyst")).toBeNull();
  });

  it("windowForDuration picks the smallest covering preset", () => {
    expect(windowForDuration(2 * 3_600_000)).toBe("lt_6h");
  });

  it("zero-key translator sets freshness and cleans the search text", async () => {
    const res = await translateNaturalQueryToFilters(
      "remote business analyst posted in the last hour, pakistan friendly",
      { provider: "deterministic", model: "deterministic-nlp" } as never
    );
    expect(res.patch.freshness).toBe("lt_1h");
    expect(res.patch.search).toBe("business analyst");
    expect(res.patch.onlyPakistanFriendly).toBe(true);
  });
});

import { stripHtml } from "@/lib/normalizer";

describe("stripHtml", () => {
  it("handles entity-escaped HTML from Greenhouse", () => {
    const out = stripHtml("&lt;p&gt;&lt;strong&gt;GAQ327R300&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;Role&amp;nbsp;summary &amp;amp; more&lt;/p&gt;");
    expect(out).toBe("GAQ327R300 Role summary & more");
  });
  it("handles plain HTML and numeric entities", () => {
    expect(stripHtml("<div>It&#39;s <b>great</b> &#x2014; yes</div>")).toBe("It's great — yes");
  });
});
