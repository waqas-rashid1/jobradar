import type { GeoEligibility, WorkplaceType } from "@/types";

export interface GeoClassificationResult {
  workplaceType: WorkplaceType;
  geoEligibility: GeoEligibility;
  geoEvidence: string;
  geoConfidence: number;
  pakistanEligible: boolean;
}

const RESTRICTED_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bu\.?s\.?\s*citizens?\s*(only|required)\b/i, label: "US Citizenship required" },
  { re: /\bmust\s+be\s+(authorized|eligible)\s+to\s+work\s+in\s+the\s+(united\s+states|us|u\.s\.|uk|canada|eu)\b/i, label: "Regional work authorization required" },
  { re: /\bwithout\s+(visa\s+)?sponsorship\b/i, label: "No visa sponsorship" },
  { re: /\bno\s+(h1b|visa)\s+sponsorship\b/i, label: "No visa sponsorship" },
  { re: /\bsecurity\s+clearance\b|\bpublic\s+trust\b|\bsecret\s+clearance\b/i, label: "Security clearance required" },
  { re: /\b(us|u\.s\.|usa|united\s+states|uk|canada|australia|germany|eu)\s+(residents?|only|based)\b/i, label: "Country residency restriction" },
  { re: /\bremote\s*[-–—(]?\s*(us|u\.s\.|usa|united\s+states|north\s+america|uk|eu|canada)\s*(only)?\b/i, label: "Country-scoped remote" },
  { re: /\bmust\s+(reside|live|be\s+located)\s+in\b/i, label: "Explicit residency requirement" },
  { re: /\bw-?2\s+(only|employees?)\b/i, label: "W2 employment restriction" },
  { re: /\b(c2c|corp[- ]to[- ]corp).{0,25}(us\s*citizen|green\s*card|gc-ead|h-?1b)\b/i, label: "US-authorized C2C only" },
];

const PAKISTAN_EXPLICIT_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bpakistan\b/i, label: "Mentions Pakistan explicitly" },
  { re: /\b(karachi|lahore|islamabad|rawalpindi|faisalabad|peshawar)\b/i, label: "Mentions Pakistani city" },
  { re: /\bpk\s+remote\b|\bremote\s*[-–(]\s*pk\b/i, label: "PK remote tag" },
];

const WORLDWIDE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bworldwide\b/i, label: "Worldwide" },
  { re: /\bwork\s+from\s+anywhere\b|\bremote\s*(?:•|-|–|\(|from)?\s*anywhere\b|\beverywhere\b/i, label: "Work from anywhere" },
  { re: /\bglobal\s+(remote|team|talent|hiring|workforce)\b|\bremote\s*\(global\)/i, label: "Global remote hiring" },
  { re: /\b100%\s*distributed\b|\bfully\s+distributed\b|\basync[- ]first\b/i, label: "Distributed / async global team" },
  { re: /\bno\s+(geo|geographic|location|country)\s+restrictions?\b/i, label: "No geographic restriction" },
  { re: /\b(hire|hiring|open)\s+(globally|worldwide|internationally)\b/i, label: "Open internationally" },
  { re: /\b(deel|remote\.com|oyster|employer\s+of\s+record)\b/i, label: "Global EOR / contractor setup" },
];

const EMEA_APAC_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bapac\b|\basia[- ]pacific\b|\bsouth\s+asia\b/i, label: "APAC / South Asia region" },
  { re: /\bemea\b|\bmea\b|\bmiddle\s+east\s*(?:&|and)?\s*africa\b/i, label: "EMEA / MEA region" },
  { re: /\binternational\s+(remote|contractors?)\b/i, label: "International contractor friendly" },
  { re: /\bremote\s*\(?(?:any\s+timezone|flexible\s+timezone)\)?/i, label: "Flexible global timezone" },
];

export function detectWorkplaceType(
  locationRaw: string,
  title: string,
  description: string,
  explicitWorkplace?: string | null
): WorkplaceType {
  const hint = (explicitWorkplace || "").toLowerCase();
  if (hint === "remote") return "remote";
  if (hint === "hybrid") return "hybrid";
  if (hint === "onsite" || hint === "on-site" || hint === "in-person") return "onsite";

  const combined = `${title} ${locationRaw}`.toLowerCase();
  if (/\bhybrid\b/.test(combined)) return "hybrid";
  if (/\bremote\b|\btelecommute\b|\bwork\s+from\s+(home|anywhere)\b|\bwfh\b/.test(combined)) {
    return "remote";
  }
  if (/\bon-?site\b|\bin-?office\b|\bin-?person\b/.test(combined)) return "onsite";

  const descSample = description.slice(0, 1200).toLowerCase();
  if (/\bfully\s+remote\b|\b100%\s+remote\b|\bremote[- ]first\b/.test(descSample)) return "remote";
  if (/\bhybrid\b/.test(descSample)) return "hybrid";
  return "unknown";
}

function extractMatchSnippet(text: string, re: RegExp): string {
  const m = text.match(re);
  if (!m || m.index === undefined) return "";
  const start = Math.max(0, m.index - 40);
  const end = Math.min(text.length, m.index + m[0].length + 60);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function classifyGeoEligibility(input: {
  title: string;
  locationRaw: string;
  description: string;
  explicitWorkplace?: string | null;
  explicitWorldwide?: boolean;
}): GeoClassificationResult {
  const workplaceType = detectWorkplaceType(
    input.locationRaw,
    input.title,
    input.description,
    input.explicitWorkplace
  );

  const fullText = `${input.title}\n${input.locationRaw}\n${input.description}`;

  // 1. Explicit Pakistan match
  for (const p of PAKISTAN_EXPLICIT_PATTERNS) {
    if (p.re.test(fullText)) {
      const snippet = extractMatchSnippet(fullText, p.re);
      return {
        workplaceType: workplaceType === "unknown" ? "remote" : workplaceType,
        geoEligibility: "pakistan_explicit",
        geoEvidence: `${p.label}: "${snippet}"`,
        geoConfidence: 0.96,
        pakistanEligible: true,
      };
    }
  }

  // 2. Hard restrictions take precedence over generic "Remote" labels
  for (const r of RESTRICTED_PATTERNS) {
    if (r.re.test(fullText)) {
      const snippet = extractMatchSnippet(fullText, r.re);
      return {
        workplaceType,
        geoEligibility: "country_restricted",
        geoEvidence: `${r.label}: "${snippet}"`,
        geoConfidence: 0.91,
        pakistanEligible: false,
      };
    }
  }

  // 3. Explicit country-only locations like "United States" or "London, UK" without worldwide tags
  const locLower = input.locationRaw.toLowerCase().trim();
  const singleCountryRestricted =
    /^(united states|usa|us|u\.s\.|canada|united kingdom|uk|australia|germany|france|india|singapore|brazil)$/.test(
      locLower
    ) || /,\s*(us|usa|ca|ny|tx|fl|wa|ma|il|va|uk|gb|de|fr|au|in)\b/i.test(input.locationRaw);

  // 4. Worldwide / anywhere explicit signals
  if (input.explicitWorldwide) {
    return {
      workplaceType: workplaceType === "unknown" ? "remote" : workplaceType,
      geoEligibility: "worldwide",
      geoEvidence: "Source explicitly flagged worldwide availability",
      geoConfidence: 0.94,
      pakistanEligible: true,
    };
  }

  for (const w of WORLDWIDE_PATTERNS) {
    if (w.re.test(fullText)) {
      const snippet = extractMatchSnippet(fullText, w.re);
      return {
        workplaceType: workplaceType === "unknown" ? "remote" : workplaceType,
        geoEligibility: "worldwide",
        geoEvidence: `${w.label}: "${snippet}"`,
        geoConfidence: 0.9,
        pakistanEligible: true,
      };
    }
  }

  // 5. EMEA / APAC / South Asia remote
  for (const e of EMEA_APAC_PATTERNS) {
    if (e.re.test(fullText)) {
      const snippet = extractMatchSnippet(fullText, e.re);
      return {
        workplaceType: workplaceType === "unknown" ? "remote" : workplaceType,
        geoEligibility: "emea_apac_friendly",
        geoEvidence: `${e.label}: "${snippet}"`,
        geoConfidence: 0.82,
        pakistanEligible: true,
      };
    }
  }

  if (singleCountryRestricted && !/\b(worldwide|anywhere|global|international)\b/i.test(fullText)) {
    return {
      workplaceType,
      geoEligibility: "country_restricted",
      geoEvidence: `Location scoped to "${input.locationRaw}" without global remote wording`,
      geoConfidence: 0.78,
      pakistanEligible: false,
    };
  }

  if (workplaceType === "remote" && (locLower === "remote" || locLower === "" || locLower === "anywhere")) {
    return {
      workplaceType: "remote",
      geoEligibility: "unclear",
      geoEvidence: `Tagged "${input.locationRaw || "Remote"}" without explicit country restriction or global confirmation`,
      geoConfidence: 0.58,
      pakistanEligible: false,
    };
  }

  return {
    workplaceType,
    geoEligibility: workplaceType === "onsite" ? "country_restricted" : "unclear",
    geoEvidence: input.locationRaw ? `Location: ${input.locationRaw}` : "Location not specified",
    geoConfidence: 0.5,
    pakistanEligible: false,
  };
}
