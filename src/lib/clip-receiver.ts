import { z } from "zod";
import { CLIP_MESSAGE } from "@/lib/bookmarklet";
import { normalizeRawJob } from "@/lib/normalizer";
import type { JobListing, PlatformId } from "@/types";

const httpUrl = z
  .string()
  .max(2048)
  .refine((u) => /^https?:\/\//i.test(u), "must be http(s)");

const ClipPayloadSchema = z.object({
  type: z.literal(CLIP_MESSAGE),
  originHost: z.string().max(253),
  items: z
    .array(
      z.object({
        title: z.string().min(2).max(300),
        company: z.string().max(200).optional(),
        sourceUrl: httpUrl,
        applyUrl: httpUrl.optional(),
        locationRaw: z.string().max(300).optional(),
        descriptionHtmlOrText: z.string().max(20_000).optional(),
        publishedRaw: z.string().max(100).nullable().optional(),
      })
    )
    .max(200),
});

const HOST_TO_PLATFORM: Array<[RegExp, PlatformId, string]> = [
  [/linkedin\./, "linkedin", "LinkedIn"],
  [/indeed\./, "indeed", "Indeed"],
  [/glassdoor\./, "glassdoor", "Glassdoor"],
  [/ziprecruiter\./, "ziprecruiter", "ZipRecruiter"],
  [/monster\./, "monster", "Monster"],
  [/careerbuilder\./, "careerbuilder", "CareerBuilder"],
  [/jobright\./, "jobright", "Jobright.ai"],
  [/wellfound\./, "wellfound", "Wellfound"],
  [/dice\./, "dice", "Dice"],
  [/simplyhired\./, "simplyhired", "SimplyHired"],
  [/aapc\./, "aapc", "AAPC"],
  [/hiring\.?cafe/, "hiring_cafe", "Hiring Cafe"],
  [/workforgood\./, "workforgood", "WorkForGood"],
  [/idealist\./, "idealist", "Idealist"],
  [/powertofly\./, "powertofly", "PowerToFly"],
  [/aquent\./, "aquent", "Aquent"],
  [/theladders\./, "theladders", "TheLadders"],
  [/turing\.com/, "direct_website", "Turing"],
];

/** Validates a bookmarklet message and normalizes its cards exactly like server-scraped jobs. */
export function parseClipMessage(data: unknown): { jobs: JobListing[]; host: string } | null {
  const parsed = ClipPayloadSchema.safeParse(data);
  if (!parsed.success) return null;
  const host = parsed.data.originHost.toLowerCase();
  const match = HOST_TO_PLATFORM.find(([re]) => re.test(host));
  const source: PlatformId = match ? match[1] : "direct_website";
  const label = `${match ? match[2] : host} (Browser Capture)`;

  const jobs = parsed.data.items.map((item) =>
    normalizeRawJob({
      title: item.title,
      company: item.company || (/turing\.com/.test(host) ? "Turing" : ""),
      source,
      sourceLabel: label,
      sourceUrl: item.sourceUrl,
      applyUrl: item.applyUrl || item.sourceUrl,
      locationRaw: item.locationRaw || "",
      descriptionHtmlOrText: item.descriptionHtmlOrText || "",
      publishedRaw: item.publishedRaw ?? null,
      verificationTier: "browser_capture",
    })
  );
  return { jobs, host };
}
