import type { PlatformId } from "@/types";
import { DEFAULT_ATS_TARGETS } from "@/lib/connectors/direct-ats";

/**
 * Platforms the Live Pulse stream (src/app/api/stream/live/route.ts) checks every few seconds while the
 * page is open. "direct_website" is the Hacker News job feed. Keep this in step with that route when a
 * feed is added to or removed from the stream; the About window reads it to tag these platforms.
 */
export const LIVE_PULSE_SOURCES: PlatformId[] = Array.from(
  new Set<PlatformId>(["direct_website", "jobicy", "himalayas", "remoteok", "linkedin", ...DEFAULT_ATS_TARGETS.map((t) => t.ats as PlatformId)])
);
