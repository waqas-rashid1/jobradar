import type { ConnectorStatusInfo } from "@/types";

export type ConnectorGroup = "live" | "best_effort" | "browser" | "needs_key";

export const CONNECTOR_GROUPS: Array<{ id: ConnectorGroup; title: string; blurb: string }> = [
  { id: "live", title: "Live from the cloud", blurb: "Read directly by the server on every scrape." },
  { id: "best_effort", title: "Best effort from the cloud", blurb: "Tried from the cloud, but the site may rate-limit or block, so a run can come back empty." },
  { id: "browser", title: "Needs your browser", blurb: "Blocks cloud servers. Use the browser extension, the local Playwright worker, or the bookmarklet." },
  { id: "needs_key", title: "Needs a free API key", blurb: "Switches on by itself once its key is set on the server." },
];

/**
 * Which group a connector belongs to. Driven only by the catalog entry and the server's key settings, so a
 * platform added to the catalog is listed correctly without touching any screen.
 */
export function connectorGroup(
  connector: Pick<ConnectorStatusInfo, "id" | "cloudMode">,
  keys: { keyedSources: string[]; configuredKeyedSources: string[] }
): ConnectorGroup {
  if (keys.keyedSources.includes(connector.id) && !keys.configuredKeyedSources.includes(connector.id)) return "needs_key";
  if (connector.cloudMode === "local_playwright_only") return "browser";
  if (connector.cloudMode === "best_effort_cloud") return "best_effort";
  return "live";
}
