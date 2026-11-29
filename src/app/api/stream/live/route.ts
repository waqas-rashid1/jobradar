import { requireSignedIn } from "@/lib/auth/api";
import { fetchJsonSafe } from "@/lib/connectors/http-utils";
import { fetchLinkedInGuest } from "@/lib/connectors/boards-cloud";
import {
  DEFAULT_ATS_TARGETS,
  fetchAtsTarget,
} from "@/lib/connectors/direct-ats";
import { fetchHimalayas, fetchJobicy, fetchRemoteOk } from "@/lib/connectors/open-remote-apis";
import {
  companyFromHnJobTitle,
  discoverHackerNewsLeads,
  discoverHuggingFaceLeads,
  extractLeadsFromJobs,
} from "@/lib/leads/annotation-discovery";
import { normalizeRawJob, stripHtml } from "@/lib/normalizer";
import { MAX_QUERY_CHARS } from "@/lib/net/request-guard";
import { jobSearchFields, matchesSearch, parseSearchQuery } from "@/lib/search";
import type { AnnotationLead, JobListing } from "@/types";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

function sseEvent(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("query") || "").trim().slice(0, MAX_QUERY_CHARS);
  const intervalMs = Math.min(10_000, Math.max(900, Number(searchParams.get("intervalMs")) || 2000));
  const maxStreamMs = 240_000;
  // "remote" is a workplace requirement, not a word that must appear in the listing text.
  const requireRemote = /\bremote\b/i.test(query);
  const parsedQuery = parseSearchQuery(query.replace(/\bremote\b/gi, " "));
  const queryOk = (j: JobListing) =>
    (!requireRemote || j.workplaceType === "remote") && matchesSearch(parsedQuery, jobSearchFields(j));

  const encoder = new TextEncoder();
  const seenJobIds = new Set<string>();
  const seenLeadIds = new Set<string>();
  let lastHnMaxId = 0;

  const stream = new ReadableStream({
    async start(controller) {
      const startedAt = Date.now();
      let tick = 0;
      let closed = false;

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      req.signal.addEventListener("abort", () => {
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      });

      safeEnqueue(`retry: 1500\n`);
      safeEnqueue(
        sseEvent("status", {
          connected: true,
          query,
          intervalMs,
          startedAt: new Date(startedAt).toISOString(),
        })
      );

      while (!closed && Date.now() - startedAt < maxStreamMs) {
        const tickStart = Date.now();
        const newJobs: JobListing[] = [];
        const newLeads: AnnotationLead[] = [];

        try {
          // 1. Sub-second / Fast Real-Time Pulse: Hacker News Firebase maxitem & jobstories
          const maxRes = await fetchJsonSafe<number>(
            "https://hacker-news.firebaseio.com/v0/maxitem.json",
            2_500
          );
          if (maxRes.ok && typeof maxRes.data === "number") {
            if (lastHnMaxId === 0) {
              lastHnMaxId = maxRes.data - 4;
            }
            const upper = maxRes.data;
            const lower = Math.max(lastHnMaxId + 1, upper - 5);
            if (upper >= lower) {
              const items = await Promise.allSettled(
                Array.from({ length: upper - lower + 1 }, (_, i) =>
                  fetchJsonSafe<Record<string, unknown>>(
                    `https://hacker-news.firebaseio.com/v0/item/${lower + i}.json`,
                    2_500
                  )
                )
              );
              for (const r of items) {
                if (r.status !== "fulfilled" || !r.value.data) continue;
                const it = r.value.data;
                // Only real HN job posts; stories and comments are not vacancies and `by` is a username.
                if (it.type !== "job" || it.dead || it.deleted) continue;
                const title = String(it.title || "");
                const company = companyFromHnJobTitle(title);
                if (!company) continue;
                const text = stripHtml(String(it.text || ""));
                const hay = `${title} ${text}`.toLowerCase();
                const postUrl = String(it.url || `https://news.ycombinator.com/item?id=${String(it.id)}`);
                const job = normalizeRawJob({
                  id: `hn_live_${String(it.id)}`,
                  title,
                  company,
                  source: "direct_website",
                  sourceLabel: "HN Jobs",
                  sourceUrl: postUrl,
                  applyUrl: postUrl,
                  locationRaw: "",
                  explicitWorkplace: /\bremote\b/i.test(hay) ? "Remote" : null,
                  descriptionHtmlOrText: text || title,
                  publishedRaw: (it.time as number) ?? null,
                  verificationTier: "official_board",
                });
                if (!seenJobIds.has(job.id) && queryOk(job)) {
                  seenJobIds.add(job.id);
                  newJobs.push(job);
                }
              }
              lastHnMaxId = upper;
            }
          }

          // 2. Rotating High-Signal Job & Lead Feeds per tick
          const mod = tick % 4;
          if (mod === 0) {
            const [jobicy, him] = await Promise.allSettled([
              fetchJobicy(query),
              fetchHimalayas(query),
            ]);
            const batch = [
              ...(jobicy.status === "fulfilled" ? jobicy.value : []),
              ...(him.status === "fulfilled" ? him.value : []),
            ];
            for (const j of batch) {
              if (!seenJobIds.has(j.id) && queryOk(j)) {
                seenJobIds.add(j.id);
                newJobs.push(j);
              }
            }
          } else if (mod === 1) {
            const target = DEFAULT_ATS_TARGETS[tick % DEFAULT_ATS_TARGETS.length];
            const [atsJobs, liJobs] = await Promise.allSettled([
              fetchAtsTarget(target, query),
              fetchLinkedInGuest(query),
            ]);
            const batch = [
              ...(atsJobs.status === "fulfilled" ? atsJobs.value : []),
              ...(liJobs.status === "fulfilled" ? liJobs.value : []),
            ];
            for (const j of batch) {
              if (!seenJobIds.has(j.id) && queryOk(j)) {
                seenJobIds.add(j.id);
                newJobs.push(j);
              }
            }
          } else if (mod === 2) {
            const [hfLeads, hnLeads] = await Promise.allSettled([
              discoverHuggingFaceLeads(),
              discoverHackerNewsLeads(),
            ]);
            const batch = [
              ...(hfLeads.status === "fulfilled" ? hfLeads.value : []),
              ...(hnLeads.status === "fulfilled" ? hnLeads.value : []),
            ];
            for (const l of batch) {
              if (!seenLeadIds.has(l.id)) {
                seenLeadIds.add(l.id);
                newLeads.push(l);
              }
            }
          } else if (mod === 3) {
            const rok = await fetchRemoteOk(query).catch(() => []);
            for (const j of rok) {
              if (!seenJobIds.has(j.id) && queryOk(j)) {
                seenJobIds.add(j.id);
                newJobs.push(j);
              }
            }
          }

          if (newJobs.length > 0) {
            const derivedLeads = extractLeadsFromJobs(newJobs);
            for (const l of derivedLeads) {
              if (!seenLeadIds.has(l.id)) {
                seenLeadIds.add(l.id);
                newLeads.push(l);
              }
            }
            safeEnqueue(sseEvent("jobs", { jobs: newJobs }));
          }
          if (newLeads.length > 0) {
            safeEnqueue(sseEvent("leads", { leads: newLeads }));
          }

          safeEnqueue(
            sseEvent("pulse", {
              tick,
              at: new Date().toISOString(),
              latencyMs: Date.now() - tickStart,
              totalSeenJobs: seenJobIds.size,
              totalSeenLeads: seenLeadIds.size,
            })
          );
        } catch (err) {
          safeEnqueue(
            sseEvent("pulse", {
              tick,
              at: new Date().toISOString(),
              error: err instanceof Error ? err.message : "Tick warning",
            })
          );
        }

        tick++;
        const waitMs = Math.max(400, intervalMs - (Date.now() - tickStart));
        await new Promise((r) => setTimeout(r, waitMs));
      }

      if (!closed) {
        safeEnqueue(sseEvent("status", { reconnecting: true }));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
