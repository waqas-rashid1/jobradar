import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";
import { KEYED_SOURCES } from "@/lib/connectors/free-job-apis";
import { connectorGroup } from "@/lib/connectors/status";

describe("connector catalog (feeds the About window)", () => {
  it("lists every platform id the app knows about, so About never misses a new one", () => {
    const src = readFileSync("src/types/index.ts", "utf8");
    const block = src.slice(src.indexOf("export type PlatformId ="));
    const union = block.slice(0, block.indexOf(";"));
    const ids = [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(20);
    const inCatalog = new Set<string>(CONNECTOR_CATALOG.map((c) => c.id));
    expect(ids.filter((id) => !inCatalog.has(id))).toEqual([]);
  });

  it("has unique ids and a name, link and note for each platform", () => {
    const ids = CONNECTOR_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CONNECTOR_CATALOG) {
      expect(c.name.trim().length).toBeGreaterThan(1);
      expect(c.url).toMatch(/^https:\/\//);
      expect(c.notes.trim().length).toBeGreaterThan(5);
    }
  });

  it("every keyed source is in the catalog", () => {
    const ids = new Set<string>(CONNECTOR_CATALOG.map((c) => c.id));
    for (const k of KEYED_SOURCES) expect(ids.has(k)).toBe(true);
  });
});

describe("connectorGroup", () => {
  const none = { keyedSources: ["adzuna"], configuredKeyedSources: [] as string[] };
  it("sorts a connector into the group its catalog entry and keys imply", () => {
    expect(connectorGroup({ id: "greenhouse", cloudMode: "live_cloud" }, none)).toBe("live");
    expect(connectorGroup({ id: "linkedin", cloudMode: "best_effort_cloud" }, none)).toBe("best_effort");
    expect(connectorGroup({ id: "indeed", cloudMode: "local_playwright_only" }, none)).toBe("browser");
  });
  it("shows a keyed source as needing a key until the key is set", () => {
    expect(connectorGroup({ id: "adzuna", cloudMode: "live_cloud" }, none)).toBe("needs_key");
    expect(connectorGroup({ id: "adzuna", cloudMode: "live_cloud" }, { ...none, configuredKeyedSources: ["adzuna"] })).toBe("live");
  });
  it("places every catalog entry in some group", () => {
    for (const c of CONNECTOR_CATALOG) {
      expect(["live", "best_effort", "browser", "needs_key"]).toContain(connectorGroup(c, { keyedSources: KEYED_SOURCES, configuredKeyedSources: [] }));
    }
  });
});
