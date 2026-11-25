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
  ["Salesforce", /\bsalesforce\b|\bcrm\b/i],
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

export function classifyRoleCategory(title: string, description: string): RoleCategory {
  const t = title.toLowerCase();
  const d = description.slice(0, 1000).toLowerCase();

  if (
    /\b(data\s+annotat|data\s+label|rlhf|ai\s+trainer|linguistic\s+annotat|labeling\s+specialist|ground\s+truth|search\s+quality\s+rater|eval\s+specialist)\b/.test(
      `${t} ${d}`
    )
  ) {
    return "annotation_labeling";
  }
  if (/\b(medical\s+cod|cpc|aapc|icd-?10|rcm|revenue\s+cycle|clinical\s+cod|medical\s+bill)\b/.test(`${t} ${d}`)) {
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

  if (/\b(rlhf|llm|prompt|text\s+annotat|nlp|language\s+model|chatbot\s+eval|rag\s+eval|ai\s+trainer|content\s+label)\b/i.test(combined)) {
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
  if (/\b(urdu|multilingual|translation\s+eval|localization|bilingual\s+annotat|punjabi|arabic)\b/i.test(combined)) {
    modalities.push("multilingual_urdu");
  }
  if (/\b(ocr|document\s+parsing|invoice\s+extraction|pdf\s+labeling|table\s+extraction)\b/i.test(combined)) {
    modalities.push("ocr_document");
  }

  const explicitSignal =
    /\b(data\s+annotat|data\s+label|labeling\s+vendor|annotation\s+pipeline|ground\s+truth|human\s+feedback|rlhf|ai\s+trainer|training\s+data|dataset\s+curation|human-in-the-loop)\b/i.test(
      combined
    );

  return {
    isAnnotationRelated: explicitSignal || modalities.length >= 2,
    modalities,
  };
}

export function parseSalaryRange(rawText: string | null | undefined): {
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  salaryRaw?: string;
} {
  if (!rawText) return {};
  const text = rawText.trim();
  const match = text.match(
    /([$£€₹]|USD|EUR|GBP|CAD|AUD|PKR)?\s*(\d{2,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kK])?(?:\s*[-–—to]+\s*([$£€₹]|USD|EUR|GBP|CAD|AUD|PKR)?\s*(\d{2,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kK])?)?\s*(?:\/|\s*per\s*)?(yr|year|annum|annual|hr|hour|mo|month)?/i
  );
  if (!match) return {};

  const sym = (match[1] || match[4] || "$").toUpperCase();
  const currencyMap: Record<string, string> = {
    $: "USD",
    "£": "GBP",
    "€": "EUR",
    "₹": "INR",
    USD: "USD",
    EUR: "EUR",
    GBP: "GBP",
    CAD: "CAD",
    AUD: "AUD",
    PKR: "PKR",
  };
  const currency = currencyMap[sym] || "USD";

  const parseNum = (numStr?: string, kFlag?: string) => {
    if (!numStr) return undefined;
    const n = Number(numStr.replace(/,/g, ""));
    if (Number.isNaN(n)) return undefined;
    return kFlag ? Math.round(n * 1000) : Math.round(n);
  };

  const min = parseNum(match[2], match[3]);
  const max = parseNum(match[5], match[6]) ?? min;
  if (!min || min < 10) return {};

  const pRaw = (match[7] || "").toLowerCase();
  let salaryPeriod: SalaryPeriod = "unknown";
  if (pRaw.startsWith("h")) salaryPeriod = "hour";
  else if (pRaw.startsWith("m")) salaryPeriod = "month";
  else if (pRaw.startsWith("y") || pRaw.startsWith("a") || min >= 15_000) salaryPeriod = "year";
  else if (min <= 300) salaryPeriod = "hour";

  return {
    salaryMin: min,
    salaryMax: max,
    salaryCurrency: currency,
    salaryPeriod,
    salaryRaw: text.slice(0, 80),
  };
}
