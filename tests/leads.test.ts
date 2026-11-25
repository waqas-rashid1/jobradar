import { describe, expect, it } from "vitest";
import { computeLeadUrgency, extractLeadsFromJobs, mergeLeads } from "@/lib/leads/annotation-discovery";
import { filterAndSortLeads, DEFAULT_LEAD_FILTERS, leadsToCsv } from "@/lib/filters";
import { normalizeRawJob } from "@/lib/normalizer";

describe("B2B Annotation & Labeling Lead Discovery", () => {
  it("extracts high-urgency leads from active annotator and ML Data Ops hiring", () => {
    const job = normalizeRawJob({
      title: "Data Annotation & RLHF Evaluation Specialist",
      company: "VisionScale Labs",
      companyDomain: "https://visionscale.ai",
      source: "greenhouse",
      sourceLabel: "Greenhouse (VisionScale)",
      sourceUrl: "https://boards.greenhouse.io/visionscale/jobs/1",
      locationRaw: "Remote Worldwide",
      descriptionHtmlOrText:
        "Need human feedback RLHF evaluators and computer vision bounding box annotators. Reach out to talent@visionscale.ai.",
      publishedRaw: new Date().toISOString(),
      verificationTier: "direct_ats",
    });

    const leads = extractLeadsFromJobs([job]);
    expect(leads).toHaveLength(1);
    expect(leads[0].companyDomain).toBe("visionscale.ai");
    expect(leads[0].modalities).toContain("text_nlp_rlhf");
    expect(leads[0].modalities).toContain("image_video_cv");
    expect(leads[0].publicEmails).toContain("talent@visionscale.ai");
    expect(leads[0].urgencyScore).toBeGreaterThanOrEqual(70);
  });

  it("merges multi-signal leads and filters across lead fields + exports CSV", () => {
    const leadA = {
      id: "l1",
      companyName: "AudioMind",
      companyDomain: "audiomind.ai",
      websiteUrl: "https://audiomind.ai",
      publicEmails: [],
      modalities: ["audio_speech" as const],
      signalTypes: ["huggingface_active_dataset_model" as const],
      signalEvidence: ["Updated ASR model on Hugging Face"],
      urgencyScore: computeLeadUrgency(["huggingface_active_dataset_model"], new Date().toISOString(), ["audio_speech"]),
      activeRoles: [],
      publishedAt: new Date().toISOString(),
      timestampPrecision: "second" as const,
      firstSeenAt: new Date().toISOString(),
      pipelineStatus: "new" as const,
    };

    const leadB = {
      ...leadA,
      id: "l2",
      careersUrl: "https://audiomind.ai/careers",
      publicEmails: ["jobs@audiomind.ai"],
      signalTypes: ["active_annotator_hiring" as const],
      signalEvidence: ["Hiring Audio Transcriber"],
    };

    const merged = mergeLeads([leadA, leadB]);
    expect(merged).toHaveLength(1);
    expect(merged[0].signalTypes).toHaveLength(2);
    expect(merged[0].publicEmails).toContain("jobs@audiomind.ai");

    const filtered = filterAndSortLeads(merged, {
      ...DEFAULT_LEAD_FILTERS,
      modalities: ["audio_speech"],
      onlyWithPublicEmail: true,
      minUrgency: 60,
    });
    expect(filtered).toHaveLength(1);
    expect(leadsToCsv(filtered)).toContain("audiomind.ai");
  });
});
