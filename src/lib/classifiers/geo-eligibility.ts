import type { GeoEligibility, WorkplaceType } from "@/types";

export interface GeoClassificationResult {
  workplaceType: WorkplaceType;
  geoEligibility: GeoEligibility;
  geoEvidence: string;
  geoConfidence: number;
  pakistanEligible: boolean;
}

const RESTRICTED_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bu\.?s\.?\s*citizens?(?:hip)?\s*(only|required|is\s+required)\b/i, label: "US Citizenship required" },
  { re: /\bmust\s+(?:be|have)\s+(?:legally\s+)?(?:authorized|eligible|authori[sz]ation)\s+to\s+work\s+in\s+(?:the\s+)?(united\s+states|us|u\.s\.|usa|uk|united\s+kingdom|canada|eu|europe|australia|germany|india)\b/i, label: "Regional work authorization required" },
  { re: /\bwithout\s+(?:the\s+need\s+for\s+)?(?:current\s+or\s+future\s+)?(?:visa\s+)?sponsorship\b/i, label: "No visa sponsorship" },
  { re: /\bno\s+(?:h-?1b|visa)\s+sponsorship\b|\bunable\s+to\s+sponsor\b|\bcannot\s+sponsor\b|\bdo(?:es)?\s+not\s+(?:offer|provide)\s+(?:visa\s+)?sponsorship\b/i, label: "No visa sponsorship" },
  { re: /\bsecurity\s+clearance\b|\bpublic\s+trust\b|\bsecret\s+clearance\b|\bts\/sci\b/i, label: "Security clearance required" },
  { re: /\b(united\s+states|uk|canada|australia|germany|eu|europe|latam|north\s+america|americas)[\s-]+(residents?|only|based)\b/i, label: "Country residency restriction" },
  { re: /\b(?:US|U\.S\.|USA)[\s-]+(?:[Rr]esidents?|[Oo]nly|[Bb]ased|ONLY)\b/, label: "Country residency restriction" },
  { re: /\bremote\s*[-–—(,:]?\s*(?:within\s+(?:the\s+)?)?(united\s+states|north\s+america|americas|latam|latin\s+america|uk|eu|europe|emea|canada|australia|india)\b(?!\s*(?:or|and|\/)\s*(?:worldwide|anywhere|global))/i, label: "Country-scoped remote" },
  { re: /\b[Rr]emote\s*[-–—(,:]?\s*(?:within\s+(?:the\s+)?)?(?:US|U\.S\.|USA)\b(?!\s*(?:or|and|\/)\s*(?:[Ww]orldwide|[Aa]nywhere|[Gg]lobal))/, label: "Country-scoped remote" },
  { re: /\bmust\s+(?:reside|live|be\s+(?:located|based))\s+in\b/i, label: "Explicit residency requirement" },
  { re: /\b(?:only|exclusively)\s+(?:open|available)\s+to\s+(?:candidates|applicants|residents|people)\s+(?:in|from|based\s+in|located\s+in)\b/i, label: "Explicit residency requirement" },
  { re: /\b(?:candidates|applicants)\s+(?:must\s+be\s+)?(?:based|located)\s+in\s+(?:the\s+)?(usa|united\s+states|uk|canada|eu|europe|latam|latin\s+america|north\s+america|americas|australia|india)\b/i, label: "Explicit residency requirement" },
  { re: /\bwithin\s+(?:the\s+)?(united\s+states|united\s+kingdom|european\s+union|canada|continental\s+us|contiguous\s+us)\b/i, label: "Country residency restriction" },
  { re: /\bwithin\s+(?:the\s+)?(?:US|U\.S\.|UK|EU)\b/, label: "Country residency restriction" },
  { re: /\bw-?2\s+(only|employees?|employment)\b/i, label: "W2 employment restriction" },
  { re: /\b(c2c|corp[- ]to[- ]corp).{0,25}(us\s*citizen|green\s*card|gc-ead|h-?1b)\b/i, label: "US-authorized C2C only" },
];

const PK_TERMS = /\b(pakistan|pakistani|karachi|lahore|islamabad|rawalpindi|faisalabad|peshawar|multan)\b/i;
const PK_FRIENDLY_REGION = /\b(apac|asia[- ]pacific|asia|south\s+asia|menap|meta\s+region)\b/i;
const EMEA_REGION = /\b(emea|mea|middle\s+east\s*(?:&|and)?\s*africa)\b/i;

/** Location words that say nothing about country scope. */
const GENERIC_LOCATION =
  /\b(remote(?:ly)?|anywhere|worldwide|global(?:ly)?|international(?:ly)?|distributed|work\s+from\s+home|wfh|home[- ]based|in\s+the\s+world|the\s+world|fully|only|first|friendly|flexible|unspecified|not\s+specified|location|locations|various|multiple|eligible|check\s+listing|check\s+career\s+page|check\s+page|hn\s+startup|startup|jobs?|opportunit(?:y|ies)|flexa\s+verified|any|from|or|and|in|of|the|based|time\s*zones?|timezone|telecommute|virtual|hybrid|on-?site|utc|gmt|cet|cest|est|edt|pst|pdt|pkt|hours?|overlap|with|to|plus|minus|work(?:ing)?|everywhere|home|position|role|team|open|candidates|people|talent|countries|country|all)\b/gi;

const WORLDWIDE_LOCATION = /\b(worldwide|anywhere|global(?:ly)?|international|everywhere|any\s+country|all\s+countries)\b/i;

const WORLDWIDE_TEXT: Array<{ re: RegExp; label: string }> = [
  { re: /\bwork\s+from\s+anywhere\s+in\s+the\s+world\b|\banywhere\s+in\s+the\s+world\b/i, label: "Work from anywhere in the world" },
  { re: /\bfrom\s+any\s+(?:country|location|where\s+in\s+the\s+world)\b/i, label: "Open to any country" },
  { re: /\bno\s+(?:geo|geographic(?:al)?|location|country)\s+restrictions?\b/i, label: "No geographic restriction" },
  { re: /\b(?:hire|hiring|recruit(?:ing)?)\s+(?:globally|worldwide|internationally|from\s+anywhere)\b/i, label: "Hiring internationally" },
  { re: /\bopen\s+to\s+(?:candidates|applicants|talent)\s+(?:worldwide|globally|from\s+anywhere|everywhere|around\s+the\s+world)\b/i, label: "Open to candidates worldwide" },
  { re: /\b(?:100%|fully)\s+remote[,.]?\s+(?:from\s+)?anywhere\b/i, label: "Fully remote from anywhere" },
];

/** Known places, used to give a precise reason when a location names a specific country. */
const KNOWN_PLACE =
  /\b(united\s+states|usa|u\.s\.a?\.?|us|america|canada|mexico|brazil|argentina|chile|colombia|peru|united\s+kingdom|uk|england|scotland|wales|ireland|germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|poland|sweden|norway|denmark|finland|czechia|czech\s+republic|romania|hungary|greece|turkey|t[üu]rkiye|ukraine|israel|uae|united\s+arab\s+emirates|dubai|saudi\s+arabia|qatar|egypt|south\s+africa|nigeria|kenya|india|bangladesh|sri\s+lanka|nepal|singapore|malaysia|indonesia|philippines|vietnam|thailand|japan|south\s+korea|korea|china|hong\s+kong|taiwan|australia|new\s+zealand|europe|eu|eea|dach|nordics|benelux|latam|latin\s+america|north\s+america|americas|midwest|east\s+coast|west\s+coast|california|texas|new\s+york|florida|washington|illinois|chicago|pennsylvania|massachusetts|virginia|georgia|colorado|ontario|quebec|british\s+columbia|alberta|london|berlin|paris|toronto|vancouver|sydney|melbourne|bangalore|bengaluru|hyderabad|pune|mumbai|delhi)\b/i;
const US_STATE_SUFFIX = /,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/;

export function detectWorkplaceType(
  locationRaw: string,
  title: string,
  description: string,
  explicitWorkplace?: string | null
): WorkplaceType {
  const hint = (explicitWorkplace || "").toLowerCase().trim();
  if (hint === "remote" || hint === "fully remote") return "remote";
  if (hint === "hybrid") return "hybrid";
  if (hint === "onsite" || hint === "on-site" || hint === "in-person" || hint === "office") return "onsite";

  const combined = `${title} ${locationRaw}`.toLowerCase();
  if (/\bhybrid\b/.test(combined)) return "hybrid";
  if (/\bremote\b|\btelecommute\b|\bwork\s+from\s+(home|anywhere)\b|\bwfh\b/.test(combined)) {
    return "remote";
  }
  if (/\bon-?site\b|\bin-?office\b|\bin-?person\b/.test(combined)) return "onsite";

  const descSample = description.slice(0, 1500).toLowerCase();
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

/** What is left of a location once generic words ("Remote", "Worldwide", "•") are removed. */
export function specificLocationPart(locationRaw: string): string {
  return locationRaw
    .replace(GENERIC_LOCATION, " ")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "UTC-3 to UTC+3" style working-hours ranges; returns whether UTC+5 (Pakistan) is inside. */
function timezoneRange(text: string): { includesPakistan: boolean; snippet: string } | null {
  const m = text.match(
    /\b(?:utc|gmt)\s*([+\-−–]\s*\d{1,2})(?::?\d{2})?\s*(?:to|-|–|—|and|through)\s*(?:utc|gmt)?\s*([+\-−–]\s*\d{1,2})(?::?\d{2})?/i
  );
  if (!m || m.index === undefined) return null;
  const num = (s: string) => Number(s.replace(/[−–]/, "-").replace(/\s+/g, ""));
  const a = num(m[1]);
  const b = num(m[2]);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return { includesPakistan: lo <= 5 && hi >= 5, snippet: m[0] };
}

function result(
  workplaceType: WorkplaceType,
  geoEligibility: GeoEligibility,
  geoEvidence: string,
  geoConfidence: number,
  pakistanEligible: boolean
): GeoClassificationResult {
  return { workplaceType, geoEligibility, geoEvidence, geoConfidence, pakistanEligible };
}

/**
 * Decides whether someone living in Pakistan can take the job. Order matters: the structured
 * location field and explicit restrictions outrank generic marketing words ("global team",
 * "worldwide customers"), and a passing mention of Pakistan never overrides a US-only rule.
 */
export function classifyGeoEligibility(input: {
  title: string;
  locationRaw: string;
  description: string;
  explicitWorkplace?: string | null;
  explicitWorldwide?: boolean;
}): GeoClassificationResult {
  const detected = detectWorkplaceType(
    input.locationRaw,
    input.title,
    input.description,
    input.explicitWorkplace
  );
  const remoteish = detected === "unknown" ? "remote" : detected;
  const loc = input.locationRaw.trim();
  const specific = specificLocationPart(loc);
  const description = input.description.slice(0, 12_000);
  const fullText = `${input.title}\n${loc}\n${description}`;

  // 1. Pakistan named in the structured location is the strongest positive signal.
  if (PK_TERMS.test(loc)) {
    return result(remoteish, "pakistan_explicit", `Location lists Pakistan: "${loc}"`, 0.96, true);
  }

  // 2. Explicit residency / authorization restrictions anywhere in the posting.
  for (const r of RESTRICTED_PATTERNS) {
    if (!r.re.test(fullText)) continue;
    const snippet = extractMatchSnippet(fullText, r.re);
    if (PK_TERMS.test(snippet) || /\b(worldwide|anywhere in the world)\b/i.test(snippet)) continue;
    return result(detected, "country_restricted", `${r.label}: "${snippet}"`, 0.91, false);
  }

  // 3. Working-hours range that may or may not include UTC+5.
  const tz = timezoneRange(fullText);
  if (tz && !tz.includesPakistan) {
    return result(
      detected,
      "country_restricted",
      `Working hours "${tz.snippet}" exclude Pakistan (UTC+5)`,
      0.8,
      false
    );
  }

  // 4. Regions named in the location field.
  if (PK_FRIENDLY_REGION.test(loc) && !specificLocationPart(loc.replace(PK_FRIENDLY_REGION, " "))) {
    return result(remoteish, "emea_apac_friendly", `Region includes South Asia: "${loc}"`, 0.82, true);
  }
  if (EMEA_REGION.test(loc) && !specificLocationPart(loc.replace(EMEA_REGION, " "))) {
    return result(
      remoteish,
      "emea_apac_friendly",
      `EMEA region "${loc}" usually excludes Pakistan; verify on the listing`,
      0.6,
      false
    );
  }

  // 5. Any concrete place in the location (country, state, city) scopes the job to it.
  if (specific) {
    const known = KNOWN_PLACE.test(loc) || US_STATE_SUFFIX.test(loc);
    return result(
      detected,
      "country_restricted",
      `Location scoped to "${loc}"`,
      known ? 0.85 : 0.7,
      false
    );
  }

  // 6. Location says worldwide / anywhere, or the source flagged it, with nothing contradicting.
  if (WORLDWIDE_LOCATION.test(loc)) {
    return result(remoteish, "worldwide", `Location: "${loc}"`, 0.92, true);
  }
  if (input.explicitWorldwide) {
    return result(remoteish, "worldwide", "Source lists this job as open worldwide", 0.88, true);
  }

  // 7. Strong worldwide wording in the description (not marketing like "global team").
  for (const w of WORLDWIDE_TEXT) {
    if (w.re.test(description)) {
      return result(remoteish, "worldwide", `${w.label}: "${extractMatchSnippet(description, w.re)}"`, 0.78, true);
    }
  }
  if (tz?.includesPakistan) {
    return result(remoteish, "emea_apac_friendly", `Working hours "${tz.snippet}" include UTC+5`, 0.72, true);
  }
  if (PK_TERMS.test(description)) {
    return result(
      remoteish,
      "pakistan_explicit",
      `Mentions Pakistan: "${extractMatchSnippet(description, PK_TERMS)}"`,
      0.8,
      true
    );
  }
  if (PK_FRIENDLY_REGION.test(description) && /\b(remote|hire|hiring|candidates|based)\b/i.test(description)) {
    return result(
      remoteish,
      "emea_apac_friendly",
      `Mentions APAC / South Asia: "${extractMatchSnippet(description, PK_FRIENDLY_REGION)}"`,
      0.65,
      true
    );
  }

  if (detected === "remote") {
    return result(
      "remote",
      "unclear",
      `Tagged "${loc || "Remote"}" without a country restriction or a worldwide confirmation`,
      0.55,
      false
    );
  }

  return result(
    detected,
    "unclear",
    loc ? `Location: ${loc}` : "Location not specified",
    0.5,
    false
  );
}
