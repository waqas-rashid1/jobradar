export type TimestampPrecision =
  | "millisecond"
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "unknown";

export type FreshnessWindow =
  | "lt_1s"
  | "lt_10s"
  | "lt_1m"
  | "lt_5m"
  | "lt_15m"
  | "lt_1h"
  | "lt_6h"
  | "lt_24h"
  | "lt_7d"
  | "custom"
  | "all";

export type TimestampMode = "either" | "detected" | "published";

export type GeoEligibility =
  | "worldwide"
  | "pakistan_explicit"
  | "emea_apac_friendly"
  | "country_restricted"
  | "unclear";

export type WorkplaceType = "remote" | "hybrid" | "onsite" | "unknown";

export type RoleCategory =
  | "business_analyst"
  | "tech_analyst"
  | "data_ai"
  | "annotation_labeling"
  | "medical_aapc"
  | "engineering"
  | "product_ops"
  | "other";

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contract"
  | "freelance"
  | "internship"
  | "unknown";

export type SeniorityLevel =
  | "entry"
  | "mid"
  | "senior"
  | "lead"
  | "executive"
  | "unknown";

export type SalaryPeriod = "year" | "month" | "hour" | "unknown";

export type VerificationTier = "direct_ats" | "official_board" | "aggregator" | "browser_capture";

export type PlatformId =
  | "indeed"
  | "ziprecruiter"
  | "linkedin"
  | "monster"
  | "jobright"
  | "glassdoor"
  | "hiring_cafe"
  | "dice"
  | "direct_website"
  | "aapc"
  | "simplyhired"
  | "careerbuilder"
  | "wellfound"
  | "aquent"
  | "workforgood"
  | "idealist"
  | "theladders"
  | "flexa"
  | "diversityjobs"
  | "powertofly"
  | "greenhouse"
  | "lever"
  | "ashby"
  | "workable"
  | "smartrecruiters"
  | "himalayas"
  | "arbeitnow"
  | "remoteok"
  | "jobicy"
  | "remotive"
  | "weworkremotely"
  | "workingnomads"
  | "adzuna"
  | "usajobs"
  | "jooble"
  | "remotefirstjobs"
  | "jobspresso"
  | "nodesk"
  | "larajobs"
  | "hn_hiring";

export interface JobListing {
  id: string;
  dedupKey: string;
  title: string;
  company: string;
  companyDomain?: string;
  source: PlatformId;
  sourceLabel: string;
  alsoFoundOn?: string[];
  sourceUrl: string;
  applyUrl: string;
  atsType?: string;
  locationRaw: string;
  country?: string;
  workplaceType: WorkplaceType;
  geoEligibility: GeoEligibility;
  geoEvidence: string;
  geoConfidence: number;
  pakistanEligible: boolean;
  roleCategory: RoleCategory;
  employmentType: EmploymentType;
  seniority: SeniorityLevel;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  salaryRaw?: string;
  skills: string[];
  descriptionSnippet: string;
  descriptionFull?: string;
  publishedAt: string | null;
  timestampPrecision: TimestampPrecision;
  firstSeenAt: string;
  scrapedAt: string;
  verificationTier: VerificationTier;
  companyStage?: string;
  companySize?: string;
  hasVisaSponsorship?: boolean;
  isAnnotationRelated: boolean;
}

export type AnnotationModality =
  | "text_nlp_rlhf"
  | "image_video_cv"
  | "audio_speech"
  | "lidar_3d_robotics"
  | "medical_clinical_aapc"
  | "multilingual_urdu"
  | "ocr_document";

export type LeadSignalType =
  | "active_annotator_hiring"
  | "ml_data_ops_leadership"
  | "huggingface_active_dataset_model"
  | "hackernews_live_hiring_launch"
  | "github_ai_vision_repo"
  | "yc_ai_startup"
  | "direct_domain_crawl";

export type PipelineStatus = "new" | "qualified" | "pitched" | "replied" | "partnered" | "archived";

export interface AnnotationLead {
  id: string;
  companyName: string;
  companyDomain: string;
  websiteUrl: string;
  careersUrl?: string;
  contactUrl?: string;
  linkedinUrl?: string;
  githubUrl?: string;
  huggingfaceUrl?: string;
  publicEmails: string[];
  country?: string;
  industry?: string;
  companyStage?: string;
  companySize?: string;
  modalities: AnnotationModality[];
  signalTypes: LeadSignalType[];
  signalEvidence: string[];
  urgencyScore: number;
  activeRoles: Array<{ title: string; url: string; source: string; postedAt?: string | null }>;
  publishedAt: string | null;
  timestampPrecision: TimestampPrecision;
  firstSeenAt: string;
  pipelineStatus: PipelineStatus;
  notes?: string;
  draftedEmail?: string;
  draftedLinkedinDm?: string;
}

export interface JobFilterState {
  search: string;
  excludeKeywords: string;
  freshness: FreshnessWindow;
  timestampMode: TimestampMode;
  customSinceIso?: string;
  customUntilIso?: string;
  sources: PlatformId[];
  geoEligibility: GeoEligibility[];
  onlyPakistanFriendly: boolean;
  workplaceTypes: WorkplaceType[];
  roleCategories: RoleCategory[];
  employmentTypes: EmploymentType[];
  seniorities: SeniorityLevel[];
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  /** Free-text location match (city/country), e.g. from "onsite in Lahore". */
  locationQuery?: string;
  onlyWithSalary: boolean;
  requiredSkills: string[];
  verificationTiers: VerificationTier[];
  onlyAnnotationRelated: boolean;
  sortBy: "newest" | "relevance" | "my_match" | "salary_desc" | "geo_confidence" | "company_asc";
}

export interface LeadFilterState {
  search: string;
  freshness: FreshnessWindow;
  timestampMode: TimestampMode;
  modalities: AnnotationModality[];
  signalTypes: LeadSignalType[];
  minUrgency: number;
  pipelineStatuses: PipelineStatus[];
  onlyWithPublicEmail: boolean;
  onlyWithCareersOrContact: boolean;
  sortBy: "urgency_desc" | "newest" | "company_asc";
}

export type LLMProviderId = "deterministic" | "groq" | "gemini" | "openrouter" | "ollama";

export interface LLMRuntimeConfig {
  provider: LLMProviderId;
  model: string;
  autoFallback: boolean;
  keys: {
    groq?: string;
    gemini?: string;
    openrouter?: string;
    ollamaBaseUrl?: string;
  };
}

export interface ConnectorStatusInfo {
  id: PlatformId;
  name: string;
  category: "major_board" | "niche_url" | "direct_ats" | "open_remote";
  cloudMode: "live_cloud" | "best_effort_cloud" | "local_playwright_only";
  supportsLiveStream: boolean;
  url: string;
  notes: string;
}

export interface ScrapeRunResult {
  jobs: JobListing[];
  connectorDiagnostics: Array<{
    source: PlatformId;
    sourceLabel: string;
    ok: boolean;
    count: number;
    durationMs: number;
    modeUsed: "cloud_http" | "local_playwright" | "skipped" | "error";
    message?: string;
  }>;
  ranAt: string;
}
