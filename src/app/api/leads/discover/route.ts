import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DEFAULT_ATS_TARGETS,
  fetchAtsTarget,
} from "@/lib/connectors/direct-ats";
import { fetchHimalayas, fetchRemotive } from "@/lib/connectors/open-remote-apis";
import { errorResponse } from "@/lib/net/request-guard";
import {
  discoverGitHubAiLeads,
  discoverHackerNewsLeads,
  discoverHuggingFaceLeads,
  discoverYcStartupLeads,
  enrichCompanyDomain,
  extractLeadsFromJobs,
  mergeLeads,
} from "@/lib/leads/annotation-discovery";
import { getServerDb } from "@/lib/storage/server-db";
import type { AnnotationModality } from "@/types";

export const maxDuration = 60;

const DiscoverSchema = z.object({
  sources: z
    .array(z.enum(["ats_hiring", "hackernews", "huggingface", "github", "yc_ai"]))
    .default(["ats_hiring", "hackernews", "huggingface", "github", "yc_ai"]),
  modalities: z.array(z.string().max(40)).max(10).optional(),
  customDomains: z.array(z.string().trim().min(3).max(253)).max(6).optional(),
});

export async function POST(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  try {
    const body = DiscoverSchema.parse(await req.json().catch(() => ({})));
    const db = await getServerDb();

    const tasks: Array<Promise<ReturnType<typeof extractLeadsFromJobs>>> = [];

    if (body.sources.includes("ats_hiring")) {
      const aiTargets = DEFAULT_ATS_TARGETS.filter((t) => t.focus === "ai_annotation");
      tasks.push(
        Promise.allSettled([
          ...aiTargets.map((t) => fetchAtsTarget(t, "")),
          fetchHimalayas("annotation"),
          fetchRemotive("data labeling"),
        ]).then((results) => {
          const allJobs = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
          const storedJobsPromise = db.listJobs(300).catch(() => []);
          return storedJobsPromise.then((stored) =>
            extractLeadsFromJobs([...allJobs, ...stored])
          );
        })
      );
    }

    if (body.sources.includes("hackernews")) {
      tasks.push(discoverHackerNewsLeads());
    }
    if (body.sources.includes("huggingface")) {
      tasks.push(discoverHuggingFaceLeads(body.modalities as AnnotationModality[] | undefined));
    }
    if (body.sources.includes("github")) {
      tasks.push(discoverGitHubAiLeads());
    }
    if (body.sources.includes("yc_ai")) {
      tasks.push(discoverYcStartupLeads());
    }
    if (body.customDomains && body.customDomains.length > 0) {
      tasks.push(
        Promise.allSettled(body.customDomains.slice(0, 6).map((d) => enrichCompanyDomain(d))).then(
          (res) =>
            res
              .filter(
                (r): r is PromiseFulfilledResult<NonNullable<Awaited<ReturnType<typeof enrichCompanyDomain>>>> =>
                  r.status === "fulfilled" && r.value !== null
              )
              .map((r) => r.value)
        )
      );
    }

    const settled = await Promise.allSettled(tasks);
    const rawLeads = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    const merged = mergeLeads(rawLeads);

    if (merged.length > 0) {
      await db.upsertLeads(merged);
    }

    return NextResponse.json({
      leads: merged,
      count: merged.length,
      storage: db.kind,
      ranAt: new Date().toISOString(),
    });
  } catch (err) {
    return errorResponse(err, "Lead discovery failed");
  }
}
