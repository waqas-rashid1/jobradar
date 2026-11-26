import type {
  AnnotationModality,
  EmploymentType,
  RoleCategory,
  SalaryPeriod,
  SeniorityLevel,
} from "@/types";

const SKILLS_CATALOG: Array<[string, RegExp]> = [
  ["SQL", /\bsql\b|\bpostgresql\b|\bmysql\b|\bt-sql\b|\bpl\/sql\b/i],
  ["Python", /\bpython\b/i],
  ["Power BI", /\bpower\s*bi\b/i],
  ["Tableau", /\btableau\b/i],
  ["Excel", /\bexcel\b|\bvlookup\b|\bpivot\s*tables?\b/i],
  ["Jira", /\bjira\b/i],
  ["Confluence", /\bconfluence\b/i],
  ["Agile / Scrum", /\bagile\b|\bscrum\b|\bkanban\b/i],
  ["BPMN / Visio", /\bbpmn\b|\bvisio\b|\blucidchart\b/i],
  ["Salesforce", /\bsalesforce\b/i],
  ["CRM", /\bcrm\b|\bhubspot\b/i],
  ["SAP", /\bsap\b|\bs\/4hana\b/i],
  ["ERP", /\berp\b|\bnetsuite\b|\bworkday\b/i],
  ["Snowflake", /\bsnowflake\b/i],
  ["dbt", /\bdbt\b/i],
  ["Looker", /\blooker\b/i],
  ["BigQuery", /\bbigquery\b/i],
  ["AWS", /\baws\b|\bamazon\s+web\s+services\b/i],
  ["Azure", /\bazure\b/i],
  ["GCP", /\bgcp\b|\bgoogle\s+cloud\b/i],
  ["LLM / GenAI", /\bllm\b|\blarge\s+language\s+model\b|\bgenai\b|\bgenerative\s+ai\b/i],
  ["RLHF / Eval", /\brlhf\b|\bmodel\s+evaluation\b|\bai\s+trainer\b|\bprompt\s+eval/i],
  ["Data Annotation", /\bdata\s+annotat|\bdata\s+label|\bbounding\s+box|\b(?:image|semantic|instance|video|lidar|point[\s-]cloud)\s+segmentation\b|\bannotation\s+(?:guideline|tool|task|project)s?\b|\blabel(?:l)?ing\s+(?:tool|task|project)s?\b/i],
  ["Computer Vision", /\bcomputer\s+vision\b|\bopencv\b|\byolo\b|\bcvat\b|\blidar\b/i],
  ["NLP / Transcription", /\bnlp\b|\btranscription\b|\blinguistic\b|\bspeech\b|\basr\b/i],
  ["ICD-10 / CPT (AAPC)", /\bicd-?10\b|\bcpt\b|\bcpc\b|\baapc\b|\bmedical\s+cod/i],
  ["HIPAA / EHR", /\bhipaa\b|\behr\b|\bemr\b|\bepic\b/i],
  ["REST API / JSON", /\brest\s*api\b|\bjson\b|\bgraphql\b|\bpostman\b/i],
  ["TypeScript / JS", /\btypescript\b|\bjavascript\b|\breact\b|\bnode\.?js\b/i],
  ["Product Analytics", /\bamplitude\b|\bmixpanel\b|\bga4\b|\bgoogle\s+analytics\b/i],
];

export function extractSkills(text: string): string[] {
  const found: string[] = [];
  for (const [label, re] of SKILLS_CATALOG) {
    if (re.test(text)) found.push(label);
  }
  return found.slice(0, 12);
}

/** Explicit annotation / human-data work. Company boilerplate alone is not enough (see below). */
const ANNOTATION_EXPLICIT =
  /\b(data\s+annotat\w*|data\s+label\w*|annotat(?:or|ors)\b|annotation\s+(?:specialist|pipeline|project|task|guideline|team)s?|label(?:l)?ing\s+(?:vendor|specialist|project|task|team)s?|ground[\s-]truth|human\s+feedback|rlhf|ai\s+(?:trainer|tutor)s?|search\s+quality\s+rater|human-in-the-loop|preference\s+data)\b/i;
/** Titles that are plausibly annotation work but need the description to confirm it. */
const ANNOTATION_TITLE_HINT =
  /\b(annotat\w*|label(?:l)?er|label(?:l)?ing|rater|evaluator|rlhf|data\s+specialist|linguist|ai\s+writer|model\s+trainer|prompt\s+writer|transcri\w*|tutor|trainer)\b/i;

export function isAnnotationRole(title: string, description: string): boolean {
  if (ANNOTATION_EXPLICIT.test(title)) return true;
  return ANNOTATION_TITLE_HINT.test(title) && ANNOTATION_EXPLICIT.test(description.slice(0, 4000));
}

export function classifyRoleCategory(title: string, description: string): RoleCategory {
  const t = title.toLowerCase();
  const d = description.slice(0, 1500).toLowerCase();

  if (isAnnotationRole(title, description)) {
    return "annotation_labeling";
  }
  if (
    /\b(medical\s+cod\w*|coder|cpc|aapc|icd-?10|rcm|revenue\s+cycle|clinical\s+cod\w*|medical\s+bill\w*|coding\s+specialist)\b/.test(t) ||
    /\b(medical\s+cod\w*|icd-?10|aapc|cpc\s+certif\w*|certified\s+professional\s+coder)\b/.test(d)
  ) {
    return "medical_aapc";
  }
  if (/\b(business\s+analyst|ba\b|business\s+systems?\s+analyst|functional\s+analyst|erp\s+analyst|process\s+analyst)\b/.test(t)) {
    return "business_analyst";
  }
  if (/\b(technical\s+analyst|systems?\s+analyst|it\s+analyst|solutions?\s+analyst|operations?\s+analyst|bi\s+analyst|analytics\s+engineer)\b/.test(t)) {
    return "tech_analyst";
  }
  if (/\b(data\s+analyst|data\s+scientist|machine\s+learning|ai\s+engineer|ml\s+engineer|research\s+scientist|ai\s+specialist|prompt\s+engineer)\b/.test(t)) {
    return "data_ai";
  }
  if (/\b(product\s+manager|project\s+manager|scrum\s+master|operations\s+manager|program\s+manager)\b/.test(t)) {
    return "product_ops";
  }
  if (/\b(engineer|developer|architect|devops|sre|qa|tester)\b/.test(t)) {
    return "engineering";
  }
  return "other";
}

export function detectEmploymentType(text: string, hint?: string | null): EmploymentType {
  const combined = `${hint || ""} ${text}`.toLowerCase();
  if (/\bintern(ship)?\b/.test(combined)) return "internship";
  if (/\bfreelance\b|\b1099\b|\bindependent\s+contractor\b/.test(combined)) return "freelance";
  if (/\bcontract\b|\bc2c\b|\btemporary\b|\bseasonal\b/.test(combined)) return "contract";
  if (/\bpart[- ]time\b/.test(combined)) return "part_time";
  if (/\bfull[- ]time\b|\bpermanent\b|\bfte\b/.test(combined)) return "full_time";
  return "unknown";
}

export function detectSeniority(title: string, text: string): SeniorityLevel {
  const t = title.toLowerCase();
  if (/\b(vp|vice\s+president|director|head\s+of|chief|c-level|executive)\b/.test(t)) return "executive";
  if (/\b(principal|staff|lead|manager|architect)\b/.test(t)) return "lead";
  if (/\b(sr\.?|senior|iii|iv)\b/.test(t)) return "senior";
  if (/\b(jr\.?|junior|entry|associate|intern|graduate|trainee|i\b)\b/.test(t)) return "entry";
  if (/\b(mid[- ]level|ii)\b/.test(`${t} ${text.slice(0, 500).toLowerCase()}`)) return "mid";
  return "unknown";
}

export function detectAnnotationNeed(title: string, description: string): {
  isAnnotationRelated: boolean;
  modalities: AnnotationModality[];
} {
  const combined = `${title} ${description.slice(0, 2200)}`;
  const modalities: AnnotationModality[] = [];

  if (/\b(rlhf|text\s+annotat\w*|llm\s+eval\w*|model\s+eval\w*|prompt\s+(?:writing|eval\w*)|chatbot\s+eval\w*|rag\s+eval\w*|ai\s+(?:trainer|tutor)s?|content\s+label\w*|preference\s+(?:data|ranking)|response\s+rating|human\s+feedback)\b/i.test(combined)) {
    modalities.push("text_nlp_rlhf");
  }
  if (/\b(image\s+annotat|video\s+annotat|bounding\s+box|polygon\s+annotat|(?:image|semantic|instance|video)\s+segmentation|computer\s+vision|cvat|roboflow|keypoint\s+annotat)\b/i.test(combined)) {
    modalities.push("image_video_cv");
  }
  if (/\b(audio\s+annotat|speech\s+to\s+text|transcription|asr|tts|voice\s+data|diarization|phonetic)\b/i.test(combined)) {
    modalities.push("audio_speech");
  }
  if (/\b(lidar|point\s+cloud|3d\s+annotat|autonomous\s+vehicle|robotics\s+data|sensor\s+fusion)\b/i.test(combined)) {
    modalities.push("lidar_3d_robotics");
  }
  if (/\b(medical\s+cod|clinical\s+annotat|radiology\s+label|dicom|icd-?10|ehr\s+abstraction|aapc)\b/i.test(combined)) {
    modalities.push("medical_clinical_aapc");
  }
  if (/\b(urdu|multilingual\s+(?:annotat\w*|data|eval\w*)|translation\s+eval\w*|bilingual\s+annotat\w*|punjabi)\b/i.test(combined)) {
    modalities.push("multilingual_urdu");
  }
  if (/\b(ocr|document\s+parsing|invoice\s+extraction|pdf\s+labeling|table\s+extraction)\b/i.test(combined)) {
    modalities.push("ocr_document");
  }

  return {
    isAnnotationRelated: isAnnotationRole(title, description),
    modalities,
  };
}

export interface ParsedSalary {
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  salaryRaw?: string;
}

const CUR = String.raw`(?:US\$|CA\$|C\$|AU\$|A\$|\$|£|€|₹|Rs\.?|PKR|USD|EUR|GBP|CAD|AUD|INR)`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?![\d,])|\d+(?:\.\d+)?`;
const MULT = String.raw`(?:k|m(?![a-z])|lpa|lakhs?|lacs?)`;
const PERIOD = String.raw`(?:\s*(?:\/|per|an?)\s*(hour|hr|year|yr|annum|month|mo|week|wk|day)\b|\s*(annually|yearly|monthly|hourly|weekly|p\.?\s?a\.?(?![a-z])))`;

const SALARY_RE = new RegExp(
  String.raw`(up\s*to|upto|max(?:imum)?(?:\s+of)?|from|starting\s+(?:at|from)|min(?:imum)?(?:\s+of)?)?\s*` +
    String.raw`(${CUR})?\s?(${NUM})\s?(${MULT})?\s?(${CUR})?` +
    String.raw`(?:\s*(?:-|–|—|to)\s*(${CUR})?\s?(${NUM})\s?(${MULT})?\s?(${CUR})?)?` +
    String.raw`(?:${PERIOD})?`,
  "gi"
);

const SALARY_CONTEXT = /\b(salary|salaries|compensation|pay(?:\s+range|\s+band)?|base|wages?|stipend|ote|rate|ctc|package|remuneration|earn(?:ings)?)\b[^.\n]{0,40}$/i;
const NOT_PAY_BEFORE = /\b(price|pricing|plans?|subscriptions?|costs?|fees?|funding|funded|raised|revenue|valuation|arr|budget|spend|savings?|discount|grants?|prizes?|awards?|investment|backed|series\s+[a-e])\b[^.\n]{0,40}$/i;
const NOT_MONEY_AFTER = /^\s*\+?\s*(%|percent|million|billion|in\s+(?:funding|revenue|arr|sales)|funding|raised|revenue|valuation|employees|people|staff|companies|businesses|customers|clients|users|members|countries|cities|offices|locations|years?|yrs|months?\s+(?:of|experience)|hours?\s+(?:of|a\s+week|per\s+week)|downloads|stars|reviews|applicants|students|teams?|million\s+(?:users|people|customers))/i;

const CURRENCY_CODES: Record<string, string> = {
  "$": "USD",
  "US$": "USD",
  USD: "USD",
  "C$": "CAD",
  "CA$": "CAD",
  CAD: "CAD",
  "A$": "AUD",
  "AU$": "AUD",
  AUD: "AUD",
  "£": "GBP",
  GBP: "GBP",
  "€": "EUR",
  EUR: "EUR",
  "₹": "INR",
  INR: "INR",
  PKR: "PKR",
};

function currencyCode(token: string | undefined, fullText: string): string | undefined {
  if (!token) return undefined;
  const t = token.toUpperCase().replace(/\.$/, "");
  if (t === "RS") {
    return /\b(pakistan|pkr|karachi|lahore|islamabad|rawalpindi)\b/i.test(fullText) ? "PKR" : "INR";
  }
  return CURRENCY_CODES[t] ?? CURRENCY_CODES[token];
}

function toNumber(raw: string): number {
  if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) return Number(raw.replace(/\./g, ""));
  return Number(raw.replace(/,/g, ""));
}

function applyMultiplier(n: number, mult: string | undefined, hasCurrency: boolean): number | null {
  if (!mult) return n;
  const m = mult.toLowerCase();
  if (m === "k") return n * 1000;
  if (m === "m") return hasCurrency ? n * 1_000_000 : null;
  return n * 100_000; // lpa / lakh / lac
}

function periodFrom(token: string | undefined): SalaryPeriod | undefined {
  if (!token) return undefined;
  const t = token.toLowerCase().replace(/[\s.]/g, "");
  if (t.startsWith("h")) return "hour";
  if (t === "mo" || t.startsWith("month")) return "month";
  if (t.startsWith("y") || t.startsWith("annu") || t === "pa") return "year";
  return undefined; // week/day are rare and not modelled
}

/**
 * Extracts a pay range from free text. A number only counts as money when it carries a currency
 * (or LPA/lakh) or sits right after a salary keyword, which keeps "ISO 27001", "29,000 companies",
 * "50%" or "founded in 2015" from becoming salaries.
 */
export function parseSalaryRange(rawText: string | null | undefined): ParsedSalary {
  if (!rawText) return {};
  const text = rawText.slice(0, 20_000);

  for (const m of text.matchAll(SALARY_RE)) {
    const [whole, qualifier, curA, numA, multA, curB, curC, numB, multB, curD, periodA, periodB] = m;
    if (!numA || m.index === undefined) continue;
    const start = m.index + whole.indexOf(curA || numA);
    const before = text.slice(Math.max(0, start - 60), start);
    const after = text.slice(m.index + whole.length, m.index + whole.length + 30);

    if (/\b(?:iso(?:\/iec)?|soc|pci|hipaa|section|article|version|v)\s*$/i.test(before)) continue;
    if (NOT_MONEY_AFTER.test(after) || /^\s*%/.test(after)) continue;

    if (NOT_PAY_BEFORE.test(before)) continue;

    const curToken = curA || curB || curC || curD;
    const currency = currencyCode(curToken, text);
    const lakh = /^(lpa|lakhs?|lacs?)$/i.test(multA || multB || "");
    const hasContext = SALARY_CONTEXT.test(before);
    if (!currency && !lakh && !hasContext) continue;
    if (/^m$/i.test(multA || multB || "") && !hasContext) continue;

    const rawMin = toNumber(numA);
    if (!currency && !multA && !numB && rawMin >= 1900 && rawMin <= 2100) continue;

    let min = applyMultiplier(rawMin, multA, Boolean(currency));
    let max = numB ? applyMultiplier(toNumber(numB), multB, Boolean(currency)) : null;
    if (min === null || (numB && max === null)) continue;
    // "80-100k": the multiplier written once applies to both ends.
    if (max !== null && !multA && multB && rawMin < 1000) {
      min = applyMultiplier(rawMin, multB, Boolean(currency)) ?? min;
    }
    if (max !== null && max < min) continue;

    let period = periodFrom(periodA || periodB) ?? (lakh ? "year" : undefined);
    const ref = max ?? min;
    const code = currency ?? (lakh ? "INR" : undefined);
    if (!period) {
      if (code === "PKR") period = ref < 1_500_000 ? "month" : "year";
      else if (code === "INR") period = ref < 200_000 ? "month" : "year";
      else if (ref >= 10_000) period = "year";
      else continue; // "$50" with no unit is too ambiguous to publish as pay
    }

    const lowCost = code === "PKR" || code === "INR";
    const sane =
      period === "hour"
        ? ref >= 2 && ref <= (lowCost ? 50_000 : 2_000)
        : period === "month"
        ? ref >= (lowCost ? 5_000 : 300) && ref <= 50_000_000
        : ref >= (lowCost ? 100_000 : 5_000) && ref <= 500_000_000;
    if (!sane || min < 1) continue;

    const q = (qualifier || "").toLowerCase();
    const upTo = /^(up|max)/.test(q);
    const from = /^(from|starting|min)/.test(q);
    const single = max === null;
    return {
      salaryMin: single && upTo ? undefined : Math.round(min),
      salaryMax: !single ? Math.round(max as number) : from ? undefined : Math.round(min),
      salaryCurrency: code,
      salaryPeriod: period,
      salaryRaw: whole.trim().slice(0, 80),
    };
  }
  return {};
}
