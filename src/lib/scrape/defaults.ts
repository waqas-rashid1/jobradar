import type { PlatformId } from "@/types";

/** Platforms a normal scrape (and the scheduled server scrape) queries when none are picked. */
export const DEFAULT_SCRAPE_PLATFORMS: PlatformId[] = [
  "greenhouse",
  "lever",
  "ashby",
  "himalayas",
  "remoteok",
  "arbeitnow",
  "jobicy",
  "dice",
  "flexa",
  "diversityjobs",
  "linkedin",
  "wellfound",
  "weworkremotely",
  "powertofly",
  "aquent",
  "workingnomads",
  "remotefirstjobs",
  "jobspresso",
  "nodesk",
  "larajobs",
  "hn_hiring",
];
