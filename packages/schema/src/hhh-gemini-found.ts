import { z } from "zod";
import { publicHttpUrl } from "./site-email";
import { foldTradeLabel, tradeLabel, TradeIdSchema, type TradeId } from "./trades";
import {
  HhhShortlistCompanySchema,
  factExpiry,
  canonicalWebsite,
  placeMatchesTrust,
  websiteHost,
  type HhhShortlistCompany,
  type PartnerCompanyView,
  type PartnerFact,
  type PartnerTrust,
} from "./hhh-shortlist";

/** How many fresh local finds skip a new Gemini pair. */
export const FOUND_LOOKUP_COUNT = 3;
/** First-step firms considered by the local proof check. */
export const FOUND_CANDIDATE_COUNT = 10;
/** Locally proven companies returned to HandyHouseHelp. */
export const FOUND_RETURN_COUNT = 3;
/** Quality band. A fifth source stays in the evidence list and does not raise this. */
export const FOUND_SOURCE_CAP = 4;

const LOCAL_KIND: Record<string, "ov" | "sport" | "festivity"> = {
  ov: "ov",
  sport: "sport",
  sports_club: "sport",
  football_club: "sport",
  sponsor: "sport",
  festivity: "festivity",
};

const LOCAL_CATEGORY: Record<
  string,
  "local_business_association" | "sponsorship" | "local_festivity"
> = {
  local_business_association: "local_business_association",
  sponsorship: "sponsorship",
  sports_club: "sponsorship",
  football_club: "sponsorship",
  festivity: "local_festivity",
};

/**
 * National phone books and SBI registers name every firm in a trade.
 * They are not one of the accepted local organizations.
 */
const DIRECTORY_HOSTS = [
  "telefoonboek.nl",
  "detelefoongids.nl",
  "telefoongids.nl",
  "goudengids.nl",
  "bedrijvenregister.nl",
  "kvk.nl",
  "openkvk.nl",
  "openingstijden.nl",
  "openingstijden.com",
  "drimble.nl",
  "companyinfo.nl",
  "webwiki.nl",
  "cylex.nl",
  "cylex.com",
  "hotfrog.nl",
  "kompass.com",
  "infobel.com",
  "yelp.com",
  "yelp.nl",
  "trustpilot.com",
  "google.com",
  "google.nl",
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "wikipedia.org",
  "compadex.com",
  "warmtepompplek.nl",
];

const DIRECTORY_CATEGORY = new Set([
  "directory",
  "phone_book",
  "phonebook",
  "business_register",
  "national_directory",
  "sbi",
]);

const DIRECTORY_WORD =
  /sbi[-\s]?code|telefoongids|telefoonboek|gouden gids|bedrijvenregister\.nl|kvk\.nl/i;

export function nationalDirectoryHost(host: string): boolean {
  const name = host.replace(/^www\./i, "").toLowerCase();
  return DIRECTORY_HOSTS.some((item) => name === item || name.endsWith(`.${item}`));
}

export function directoryHostsIn(check: GeminiCheck): string[] {
  const hosts = new Set<string>();
  for (const source of check.sources) {
    const host = websiteHost(source.url);
    if (host && nationalDirectoryHost(host)) hosts.add(host);
  }
  return [...hosts];
}

const PASS_OUTCOME = new Set(["member", "sponsor", "mentioned"]);

export const GeminiSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().min(1),
  category: z.string().min(1),
  scope: z.string().default("local"),
  place: z.string().optional(),
  description: z.string().optional(),
  list_public: z.boolean().optional(),
});
export type GeminiSource = z.infer<typeof GeminiSourceSchema>;

export const GeminiClaimSchema = z.object({
  kind: z.string().min(1),
  outcome: z.string().min(1),
  about: z.string().default("company"),
  org_name: z.string().default(""),
  relation: z.string().default(""),
  observed_name: z.string().optional(),
  source_ids: z.array(z.string()).default([]),
  pages_checked: z.array(z.string()).default([]),
  note: z.string().nullable().optional(),
});
export type GeminiClaim = z.infer<typeof GeminiClaimSchema>;

export const GeminiCheckCompanySchema = z.object({
  name: z.string().min(1),
  place: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  claims: z.array(GeminiClaimSchema).default([]),
});
export type GeminiCheckCompany = z.infer<typeof GeminiCheckCompanySchema>;

export const GeminiCheckSchema = z.object({
  place: z.string().optional(),
  trade: z.string().optional(),
  checked_on: z.string().optional(),
  sources: z.array(GeminiSourceSchema).default([]),
  companies: z.array(GeminiCheckCompanySchema).default([]),
});
export type GeminiCheck = z.infer<typeof GeminiCheckSchema>;

export type LocalHit = {
  kind:
    | "ov"
    | "sport"
    | "festivity"
    | "professional"
    | "website"
    | "search"
    | "local_org"
    | "branche";
  sourceName: string;
  url: string;
  relation: string;
  host: string;
  extra?: Record<string, unknown>;
};

export type CandidateSourceUrls = {
  website?: string;
  phone?: string;
  address?: string;
};

export type LocalMentionPointer = {
  organization: string;
  kind: "ov" | "sport" | "festivity";
  role: string;
  sourceUrl: string;
};

export type BranchePointer = {
  organization: string;
  sourceUrl: string;
};

/** A public page the find step noticed. Not evidence until the page is fetched. */
export type LocalOrganizationSeed = {
  name: string;
  url: string;
  kind: "ov" | "sport" | "festivity" | "branche";
  publicPage: string;
};

export type GeminiCandidate = {
  name: string;
  website: string;
  address: string;
  phone: string;
  email: string;
  /** Set when the company site had no public email. */
  contactUrl?: string;
  candidateBasis?: string[];
  riskFlags?: string[];
  /** Pages the model named. A pointer is not a fact. */
  sourceUrls?: CandidateSourceUrls;
  localMention?: LocalMentionPointer;
  brancheMembership?: BranchePointer;
  serviceMatch?: {
    matched: boolean;
    snippet: string | null;
    keywordsChecked: string[];
  };
  /** Eight digits read from the company site. */
  kvkNumber?: string;
  /** Set after a fetched club or branche page named the company. */
  pointerVerified?: boolean;
  verifiedHits?: LocalHit[];
};

const LANDSCAPE_LISTING_TYPES = ["members", "sponsors", "partners", "register", "search"] as const;

function landscapeListingType(value: unknown): (typeof LANDSCAPE_LISTING_TYPES)[number] {
  return typeof value === "string" &&
    (LANDSCAPE_LISTING_TYPES as readonly string[]).includes(value)
    ? (value as (typeof LANDSCAPE_LISTING_TYPES)[number])
    : "search";
}

export const GeminiLandscapeSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().url(),
  kind: z.string().min(1),
  scope: z.enum(["local", "regional", "national"]),
  place: z.string().default(""),
  listing_type: z.preprocess(landscapeListingType, z.enum(LANDSCAPE_LISTING_TYPES)),
  why_relevant: z.string().default(""),
  observed_on: z.string().default(""),
});
export type GeminiLandscapeSource = z.infer<typeof GeminiLandscapeSourceSchema>;

export const GeminiLandscapeSchema = z.object({
  sources: z.array(GeminiLandscapeSourceSchema).max(20).default([]),
});
export type GeminiLandscape = z.infer<typeof GeminiLandscapeSchema>;

/** Keep every valid source. An unknown listing label becomes search, and one bad source stays out. */
export function acceptLandscape(raw: unknown): GeminiLandscape {
  const sources =
    raw && typeof raw === "object" && Array.isArray((raw as { sources?: unknown }).sources)
      ? (raw as { sources: unknown[] }).sources
      : [];
  const kept: GeminiLandscape["sources"] = [];
  for (const source of sources) {
    const parsed = GeminiLandscapeSourceSchema.safeParse(source);
    if (!parsed.success) continue;
    kept.push(parsed.data);
    if (kept.length >= 20) break;
  }
  return { sources: kept };
}

export const GeminiEvidenceClaimSchema = z.object({
  observed_name: z.string().min(1),
  claim_type: z.enum([
    "local_connection",
    "professional_connection",
    "identity",
    "job_fit",
    "conflict",
  ]),
  outcome: z.enum(["confirmed", "conflict"]),
  source_url: z.string().url(),
  source_name: z.string().min(1),
  note: z.string().default(""),
});
export type GeminiEvidenceClaim = z.infer<typeof GeminiEvidenceClaimSchema>;

export const GeminiEvidenceCompanySchema = z.object({
  name: z.string().min(1),
  claims: z.array(GeminiEvidenceClaimSchema).max(12).default([]),
});

export const GeminiEvidenceResultSchema = z.object({
  companies: z.array(GeminiEvidenceCompanySchema).max(15).default([]),
});
export type GeminiEvidenceResult = z.infer<typeof GeminiEvidenceResultSchema>;

export const GeminiSourceCandidatesSchema = z.object({
  companies: z
    .array(
      z.object({
        name: z.string().min(1),
        website: z.string().default(""),
        address: z.string().default(""),
        phone: z.string().default(""),
        email: z.string().default(""),
        candidate_basis: z.array(z.string()).max(4).default([]),
        risk_flags: z.array(z.string()).max(4).default([]),
        observed_name: z.string().min(1),
        source_url: z.string().url(),
        source_name: z.string().min(1),
        source_scope: z.enum(["local", "regional", "national"]),
        source_kind: z.string().min(1),
      }),
    )
    .max(5)
    .default([]),
});
export type GeminiSourceCandidates = z.infer<typeof GeminiSourceCandidatesSchema>;

export const GeminiReviewSchema = z.object({
  companies: z
    .array(
      z.object({
        name: z.string().min(1),
        job_fit: z.boolean(),
        location_checked: z.boolean(),
        serves_private: z.boolean(),
        keep: z.boolean(),
        evidence_level: z.enum(["strong", "moderate", "limited"]),
        risk_flags: z.array(z.string()).max(6).default([]),
        hard_reject_reason: z.string().nullable().default(null),
        summary: z.string().min(1),
        source_urls: z.array(z.string().url()).max(6).default([]),
      }),
    )
    .max(12)
    .default([]),
});
export type GeminiReview = z.infer<typeof GeminiReviewSchema>;

export type GeminiUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

const LEAD_HOST = /(?:^|\.)(?:werkspot|trustoo|zoofy|vergelijk)\.nl$/i;
const GUIDE_HOST = /gids|eendakdekker|dakdekkeraanhuis|dakdekkers-kosten/i;
/** 080, 084, 085, 087, 088, 090 and 097. A 06 stays usable. */
const SERVICE_SWITCHBOARD = /^(?:08[04578]|090|097)/;
/** Same five-year line as the recommendation gate. A young domain is not proof. */
export const FOUND_MIN_DOMAIN_YEARS = 5;

function dutchPhoneDigits(raw: string): string[] {
  const found = new Set<string>();
  for (const match of raw.matchAll(/(?:\+31|0031|0)(?:[\s()./-]*\d){8,12}/g)) {
    let digits = (match[0] ?? "").replace(/\D/g, "");
    if (digits.startsWith("0031")) digits = `0${digits.slice(4)}`;
    else if (digits.startsWith("31") && digits.length >= 11) digits = `0${digits.slice(2)}`;
    if (!digits.startsWith("0") || digits.length < 10) continue;
    found.add(digits.slice(0, 10));
  }
  return [...found];
}

/** Keeps a geographic number or a 06. A switchboard on its own is a rejection. */
export function chooseListedPhone(raw: string): { phone: string; serviceOnly: boolean } {
  const phones = dutchPhoneDigits(raw);
  if (phones.length === 0) return { phone: raw.trim(), serviceOnly: false };
  const usable = phones.filter((phone) => !SERVICE_SWITCHBOARD.test(phone));
  if (usable.length === 0) return { phone: "", serviceOnly: true };
  const geographic = usable.find((phone) => !phone.startsWith("06"));
  const chosen = geographic ?? usable[0]!;
  if (phones.some((phone) => SERVICE_SWITCHBOARD.test(phone))) {
    return { phone: chosen, serviceOnly: false };
  }
  return { phone: raw.trim(), serviceOnly: false };
}

/** First-step firms. A lead site is dropped. A missing website is not, when a phone or address is present. */
export function reviewFoundFirms(proposed: readonly GeminiCandidate[]): {
  kept: GeminiCandidate[];
  skipped: string[];
} {
  const kept: GeminiCandidate[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const row of proposed) {
    const name = row.name.trim();
    const website = canonicalWebsite(row.website);
    const host = website ? websiteHost(website) : null;
    const phone = row.phone.trim();
    const address = row.address.trim();
    if (!name) {
      skipped.push("A row had no name.");
      continue;
    }
    const listed = chooseListedPhone(phone);
    if (listed.serviceOnly) {
      skipped.push(`${name}: service number`);
      continue;
    }
    if (host && LEAD_HOST.test(host)) {
      skipped.push(`${name}: lead site`);
      continue;
    }
    const ownSite = host && GUIDE_HOST.test(host) ? "" : (website ?? "");
    if (host && !ownSite && !phone && !address) {
      skipped.push(`${name}: guide site`);
      continue;
    }
    if (host && seen.has(host)) {
      skipped.push(`${name}: duplicate website`);
      continue;
    }
    if (!host && !phone && !address) {
      skipped.push(`${name}: no website, phone, or address`);
      continue;
    }
    if (host && ownSite) seen.add(host);
    kept.push({
      ...row,
      name,
      website: ownSite,
      address,
      phone: listed.phone || phone,
      email: row.email.trim(),
      candidateBasis: row.candidateBasis ?? [],
      riskFlags: row.riskFlags ?? [],
    });
    if (kept.length >= FOUND_CANDIDATE_COUNT) break;
  }
  return { kept, skipped };
}

export function selectFoundFirms(
  proposed: readonly GeminiCandidate[],
): GeminiCandidate[] {
  return reviewFoundFirms(proposed).kept;
}

export type GeminiFoundCompany = GeminiCandidate & {
  sourceCount: number;
  matchNote: string;
  hits: LocalHit[];
  jobFit?: boolean;
  locationChecked?: boolean;
  professionalConnection?: boolean;
  evidenceLevel?: "strong" | "moderate" | "limited";
  hardRejectReason?: string;
  /** Structural label before a fetched local page. A missing age stays gevonden. */
  listing?: "gevonden" | "geverifieerd";
  domainAgeYears?: number | null;
};

function text(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function httpsUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function namesMatch(left: string, right: string): boolean {
  const a = foldTradeLabel(left);
  const b = foldTradeLabel(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 8 && b.length >= 8 && (a.includes(b) || b.includes(a))) return true;
  return false;
}

/** Combine both AI candidate streams without letting aliases create duplicate firms. */
export function mergeGeminiCandidates(
  primary: readonly GeminiCandidate[],
  extra: readonly GeminiCandidate[],
  limit = 12,
): GeminiCandidate[] {
  const out: GeminiCandidate[] = [];
  const hosts = new Set<string>();
  for (const row of [...primary, ...extra]) {
    const host = websiteHost(row.website);
    const duplicate = out.some((current) => namesMatch(current.name, row.name));
    if (duplicate || (host && hosts.has(host))) continue;
    if (host) hosts.add(host);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

function reviewFor(candidate: GeminiCandidate, review: GeminiReview) {
  return review.companies.find((company) => namesMatch(company.name, candidate.name));
}

/** Convert the separate evidence dimensions into publishable, ranked firms. */
export function reviewedGeminiCompanies(
  candidates: readonly GeminiCandidate[],
  evidence: GeminiEvidenceResult,
  review: GeminiReview,
): GeminiFoundCompany[] {
  void evidence;
  const rows: GeminiFoundCompany[] = [];
  for (const candidate of candidates) {
    const verdict = reviewFor(candidate, review);
    if (
      !verdict ||
      !verdict.keep ||
      !verdict.job_fit ||
      !verdict.location_checked ||
      !verdict.serves_private ||
      verdict.hard_reject_reason
    ) {
      continue;
    }
    const listed = chooseListedPhone(candidate.phone);
    if (listed.serviceOnly) continue;
    rows.push({
      ...candidate,
      phone: listed.phone || candidate.phone,
      riskFlags: [...new Set([...(candidate.riskFlags ?? []), ...verdict.risk_flags])],
      sourceCount: 1,
      matchNote: verdict.summary.slice(0, 400),
      hits: [],
      jobFit: true,
      locationChecked: true,
      professionalConnection: false,
      evidenceLevel: "limited",
    });
  }
  return rankFound(rows);
}

const REVIEW_DROP_REASONS = new Set([
  "platform",
  "identity_mismatch",
  "clear_trade_mismatch",
]);

/**
 * A hard reason removes the firm. Any other keep=false stays, with a risk flag.
 * Firms the review did not mention stay as they are.
 */
export function applyReviewDecision(
  companies: readonly GeminiFoundCompany[],
  review: GeminiReview,
): { kept: GeminiFoundCompany[]; dropped: string[] } {
  const kept: GeminiFoundCompany[] = [];
  const dropped: string[] = [];
  for (const company of companies) {
    const verdict = reviewFor(company, review);
    if (!verdict) {
      kept.push(company);
      continue;
    }
    const reason = verdict.hard_reject_reason?.trim() ?? "";
    const foldedReason = foldTradeLabel(reason);
    const dutchReject =
      foldedReason.includes("vakmismatch") || foldedReason.includes("platform");
    if (!verdict.keep && (REVIEW_DROP_REASONS.has(reason) || dutchReject || !verdict.job_fit)) {
      dropped.push(`${company.name}: ${reason || "clear_trade_mismatch"}`);
      continue;
    }
    const flags = [
      ...new Set([
        ...(company.riskFlags ?? []),
        ...verdict.risk_flags,
        ...(reason ? [reason] : []),
        ...(!verdict.keep ? ["review_hold"] : []),
      ]),
    ];
    kept.push({
      ...company,
      riskFlags: flags,
      matchNote: verdict.summary.slice(0, 400) || company.matchNote,
      jobFit: verdict.job_fit,
      locationChecked: verdict.location_checked,
    });
  }
  return { kept, dropped };
}

/** Copy the review note onto firms the code already kept. It cannot add or remove one. */
export function annotateFoundReview(
  companies: readonly GeminiFoundCompany[],
  review: GeminiReview,
): GeminiFoundCompany[] {
  return companies.map((company) => {
    const verdict = reviewFor(company, review);
    if (!verdict) return company;
    return {
      ...company,
      riskFlags: [
        ...new Set([
          ...(company.riskFlags ?? []),
          ...verdict.risk_flags,
          ...(verdict.hard_reject_reason ? [verdict.hard_reject_reason] : []),
        ]),
      ],
      matchNote: verdict.summary.slice(0, 400) || company.matchNote,
      jobFit: verdict.job_fit,
      locationChecked: verdict.location_checked,
    };
  });
}

function localHits(
  companyWebsite: string,
  claims: readonly GeminiClaim[],
  sources: readonly GeminiSource[],
): LocalHit[] {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const ownHost = websiteHost(companyWebsite);
  const seen = new Map<string, LocalHit>();
  for (const claim of claims) {
    if (claim.about.trim().toLowerCase() !== "company") continue;
    if (!PASS_OUTCOME.has(claim.outcome.trim().toLowerCase())) continue;
    const kind = LOCAL_KIND[claim.kind.trim().toLowerCase()];
    if (!kind) continue;
    for (const sourceId of claim.source_ids) {
      const source = byId.get(sourceId);
      if (!source) continue;
      if (source.scope.trim().toLowerCase() !== "local") continue;
      if (DIRECTORY_CATEGORY.has(source.category.trim().toLowerCase())) continue;
      const category = LOCAL_CATEGORY[source.category.trim().toLowerCase()];
      if (!category) continue;
      const url = httpsUrl(source.url);
      const host = url ? websiteHost(url) : null;
      if (!url || !host || (ownHost && host === ownHost) || seen.has(host)) continue;
      const orgName = text(claim.org_name);
      const relation = text(claim.relation) || orgName || source.name;
      if (
        nationalDirectoryHost(host) ||
        DIRECTORY_WORD.test(`${relation}\n${source.name}\n${orgName}`)
      )
        continue;
      seen.set(host, {
        kind,
        sourceName: source.name,
        url,
        relation,
        host,
      });
    }
  }
  return [...seen.values()];
}

/** Local-organisation hits named by the check. The caller still has to fetch the page. */
export function citedLocalHits(candidate: GeminiCandidate, check: GeminiCheck): LocalHit[] {
  const checked = check.companies.find((company) => namesMatch(company.name, candidate.name));
  if (!checked) return [];
  return localHits(candidate.website || text(checked.website), checked.claims, check.sources);
}

/** Keep find-step firms that the check named, and only when a local page names the company. */
export function companiesWithLocalMention(
  candidates: readonly GeminiCandidate[],
  check: GeminiCheck,
): GeminiFoundCompany[] {
  const found: GeminiFoundCompany[] = [];
  for (const candidate of candidates) {
    const checked = check.companies.find((company) =>
      namesMatch(company.name, candidate.name),
    );
    if (!checked) continue;
    const website = candidate.website || text(checked.website);
    const hits = localHits(website, checked.claims, check.sources);
    if (hits.length === 0) continue;
    const relations = hits.map((hit) => hit.relation).filter(Boolean);
    found.push({
      name: candidate.name,
      website,
      address: candidate.address,
      phone: text(checked.phone) || candidate.phone,
      email: text(checked.email) || candidate.email,
      sourceCount: Math.min(FOUND_SOURCE_CAP, hits.length),
      matchNote: (relations.join(" · ") || "Gevonden via een lokale vermelding.").slice(
        0,
        400,
      ),
      hits,
    });
  }
  return rankFound(found);
}

export function rankFound<
  T extends {
    name: string;
    sourceCount: number;
    website?: string;
    address?: string;
    phone?: string;
    email?: string;
    matchNote?: string;
    hits?: readonly { kind: string }[];
  },
>(rows: readonly T[]): T[] {
  const local = (row: T) =>
    row.hits?.some(
      (hit) => hit.kind === "ov" || hit.kind === "sport" || hit.kind === "festivity",
    )
      ? 1
      : 0;
  const professional = (row: T) =>
    row.hits?.some((hit) => hit.kind === "professional") ? 1 : 0;
  const completeness = (row: T) =>
    [row.website, row.address, row.phone, row.email].filter((value) =>
      Boolean(value?.trim()),
    ).length;
  return [...rows]
    .sort(
      (a, b) =>
        local(b) - local(a) ||
        professional(b) - professional(a) ||
        b.sourceCount - a.sourceCount ||
        completeness(b) - completeness(a) ||
        a.name.localeCompare(b.name, "nl"),
    )
    .slice(0, FOUND_RETURN_COUNT);
}

function hasStreetAddress(address: string, place: string): boolean {
  const folded = foldTradeLabel(address);
  if (!folded) return false;
  const street =
    /straat|laan|weg|plein|kade|dijk|singel|gracht|hof|park|dreef|steeg|baan|veld/.test(
      folded,
    );
  const placeName = foldTradeLabel(place).replace(/\s+/g, "");
  const placeHit = placeName.length >= 4 && folded.replace(/\s+/g, "").includes(placeName);
  const postcode = /\b\d{4}\s?[a-z]{2}\b/i.test(address);
  return street || (/\d/.test(address) && (placeHit || postcode));
}

function placeToken(place: string): string {
  return foldTradeLabel(place).replace(/\s+/g, "");
}

function placeInUrlPath(website: string, place: string): boolean {
  const token = placeToken(place);
  if (token.length < 4 || !website.trim()) return false;
  try {
    const url = new URL(website.trim().includes("://") ? website.trim() : `https://${website.trim()}`);
    const path = foldTradeLabel(decodeURIComponent(url.pathname)).replace(/\s+/g, "");
    return path.includes(token);
  } catch {
    return false;
  }
}

function placeInHost(website: string, place: string): boolean {
  const token = placeToken(place);
  const host = websiteHost(website);
  if (!host || token.length < 4) return false;
  const labels = foldTradeLabel(host.split(".").slice(0, -1).join(" ")).replace(/\s+/g, "");
  return labels.includes(token);
}

function emailHost(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  return websiteHost(email.slice(at + 1));
}

/** A personal mailbox at an old Dutch provider is not a different company. */
const LEGACY_MAIL = /^(?:xs4all|ziggo|kpnmail|hetnet|planet|quicknet|tele2|online|casema|upcmail|kpn|zonnet)\.nl$/i;

function domainsDiffer(website: string, email: string): boolean {
  const site = websiteHost(website);
  const mail = emailHost(email);
  if (!site || !mail) return false;
  if (LEGACY_MAIL.test(mail)) return false;
  if (site === mail || site.endsWith(`.${mail}`) || mail.endsWith(`.${site}`)) return false;
  return true;
}

/** The place sits in the path, so the homepage of that host is the page to read. */
export function landingOrigin(website: string, place: string): string | null {
  if (!placeInUrlPath(website, place)) return null;
  try {
    const url = new URL(
      website.trim().includes("://") ? website.trim() : `https://${website.trim()}`,
    );
    if (url.pathname === "/" || url.pathname === "") return null;
    return `${url.protocol}//${url.host}/`;
  } catch {
    return null;
  }
}

function compact(value: string): string {
  return foldTradeLabel(value).replace(/\s+/g, "");
}

/** The name or the host is the trade plus the place, as in Airco Lisse or aircolisse.nl. */
export function tradePlaceName(args: {
  name: string;
  website: string;
  place: string;
  tradeWords: readonly string[];
}): boolean {
  const place = placeToken(args.place);
  if (place.length < 4) return false;
  const words = args.tradeWords
    .map((word) => compact(word))
    .filter((word) => word.length >= 4 && word !== place);
  if (words.length === 0) return false;
  const host = websiteHost(args.website);
  const hostLabel = host ? compact(host.split(".").slice(0, -1).join(" ")) : "";
  const targets = [compact(args.name), hostLabel].filter(Boolean);
  return targets.some((target) =>
    words.some(
      (word) => target === `${word}${place}` || target === `${place}${word}`,
    ),
  );
}

export function virtualOffice(args: {
  address: string;
  riskFlags?: readonly string[];
}): boolean {
  const hay = foldTradeLabel(`${args.address} ${(args.riskFlags ?? []).join(" ")}`);
  return hay.includes("postadres") || hay.includes("geen bezoekadres");
}

function localPage(candidate: GeminiCandidate): boolean {
  if (candidate.pointerVerified) return true;
  return (candidate.verifiedHits ?? []).some(
    (hit) =>
      hit.kind === "local_org" ||
      hit.kind === "ov" ||
      hit.kind === "sport" ||
      hit.kind === "festivity",
  );
}

/** A city landing page: the place is the page, and there is no street address there. */
export function rejectPlaceLanding(args: {
  website: string;
  email: string;
  address: string;
  place: string;
}): boolean {
  const street = hasStreetAddress(args.address, args.place);
  const inPath = placeInUrlPath(args.website, args.place);
  const inHost = placeInHost(args.website, args.place);
  const otherDomain = domainsDiffer(args.website, args.email);
  if (inPath && !street) return true;
  if (inHost && !street) return true;
  if (otherDomain && (inPath || !street)) return true;
  return false;
}

function domainDecision(
  age: number | null,
  street: boolean,
  usablePhone: boolean,
): "drop" | "gevonden" | "geverifieerd" {
  if (age == null) return "gevonden";
  if (age < FOUND_MIN_DOMAIN_YEARS) return street && usablePhone ? "gevonden" : "drop";
  return "geverifieerd";
}

/**
 * Hard no before publication. A review that says keep cannot put a dropped firm back.
 * An unknown domain age does not drop a firm that has a real number and a street.
 */
export function applyShortlistGates(args: {
  candidates: readonly GeminiCandidate[];
  place: string;
  domainAgeByHost: Readonly<Record<string, number | null>>;
  tradeWords?: readonly string[];
}): { kept: GeminiFoundCompany[]; dropped: string[] } {
  const kept: GeminiFoundCompany[] = [];
  const dropped: string[] = [];
  const tradeWords = args.tradeWords ?? [];
  for (const candidate of args.candidates) {
    const listed = chooseListedPhone(candidate.phone);
    if (listed.serviceOnly) {
      dropped.push(`${candidate.name}: service number`);
      continue;
    }
    if (virtualOffice({ address: candidate.address, riskFlags: candidate.riskFlags })) {
      dropped.push(`${candidate.name}: virtual office`);
      continue;
    }
    if (
      !localPage(candidate) &&
      tradePlaceName({
        name: candidate.name,
        website: candidate.website,
        place: args.place,
        tradeWords,
      })
    ) {
      dropped.push(`${candidate.name}: trade place name`);
      continue;
    }
    if (
      rejectPlaceLanding({
        website: candidate.website,
        email: candidate.email,
        address: candidate.address,
        place: args.place,
      })
    ) {
      dropped.push(`${candidate.name}: place landing`);
      continue;
    }
    const host = websiteHost(candidate.website);
    const age = host && host in args.domainAgeByHost ? args.domainAgeByHost[host]! : null;
    const street = hasStreetAddress(candidate.address, args.place);
    const usablePhone = dutchPhoneDigits(listed.phone).length > 0;
    const listing = domainDecision(age, street, usablePhone);
    if (listing === "drop" && !candidate.pointerVerified) {
      dropped.push(`${candidate.name}: young domain`);
      continue;
    }
    const basis = (candidate.candidateBasis ?? []).map((item) => item.trim()).filter(Boolean);
    kept.push({
      ...candidate,
      phone: listed.phone || candidate.phone,
      sourceCount: 1,
      matchNote: (basis.join("; ") || `Gevonden in ${args.place}.`).slice(0, 400),
      hits: candidate.verifiedHits ?? [],
      jobFit: true,
      locationChecked: street,
      professionalConnection: false,
      evidenceLevel: "limited",
      listing: listing === "drop" ? "gevonden" : listing,
      domainAgeYears: age,
    });
  }
  return { kept, dropped };
}

const PROOF_HIT_KINDS = new Set([
  "ov",
  "sport",
  "festivity",
  "local_org",
  "branche",
]);

function proofHit(row: GeminiFoundCompany): boolean {
  return row.hits.some((hit) => PROOF_HIT_KINDS.has(hit.kind));
}

function phoneAndStreet(row: GeminiFoundCompany): boolean {
  if (canonicalWebsite(row.website)) return false;
  const phones = dutchPhoneDigits(row.phone);
  if (phones.length === 0 || phones.every((phone) => SERVICE_SWITCHBOARD.test(phone))) return false;
  return hasStreetAddress(row.address, "plaats");
}

/** A homepage, a confirmed domain age, a fetched pointer, or a named firm with a street and a direct number. */
export function hasVerifiedFact(row: GeminiFoundCompany): boolean {
  if (canonicalWebsite(row.website)) return true;
  if (row.domainAgeYears != null && row.domainAgeYears >= FOUND_MIN_DOMAIN_YEARS) return true;
  if (proofHit(row)) return true;
  return phoneAndStreet(row);
}

/** Review only a firm with a risk flag, or with nothing beyond a website. */
export function companyNeedsReview(row: GeminiFoundCompany): boolean {
  if ((row.riskFlags ?? []).some((flag) => flag.trim())) return true;
  const rdap = row.domainAgeYears != null && row.domainAgeYears >= FOUND_MIN_DOMAIN_YEARS;
  return !rdap && !proofHit(row);
}

/** Drop firms that survived the hard gates without a fetched or RDAP fact. */
export function dropWithoutProof(rows: readonly GeminiFoundCompany[]): {
  kept: GeminiFoundCompany[];
  dropped: string[];
} {
  const kept: GeminiFoundCompany[] = [];
  const dropped: string[] = [];
  for (const row of rows) {
    if (hasVerifiedFact(row)) kept.push(row);
    else dropped.push(`${row.name}: insufficient_evidence`);
  }
  return { kept, dropped };
}

/** A fetched club, association, or festivity page raises the firm. A miss leaves it in place. */
export function attachVerifiedLocalHits(
  companies: readonly GeminiFoundCompany[],
  verified: readonly { name: string; hits: readonly LocalHit[] }[],
): GeminiFoundCompany[] {
  const next = companies.map((company) => {
    const own = websiteHost(company.website);
    const extra =
      verified.find((item) => namesMatch(item.name, company.name))?.hits ?? [];
    const hits = extra.filter((hit) => {
      if (hit.kind !== "ov" && hit.kind !== "sport" && hit.kind !== "festivity") return false;
      if (!hit.host || nationalDirectoryHost(hit.host)) return false;
      if (own && (hit.host === own || hit.host.endsWith(`.${own}`) || own.endsWith(`.${hit.host}`))) {
        return false;
      }
      return true;
    });
    const hosts = new Set(hits.map((hit) => hit.host));
    const sourceCount = Math.max(1, Math.min(FOUND_SOURCE_CAP, hosts.size || 1));
    const relation = hits
      .map((hit) => hit.relation.trim())
      .filter(Boolean)
      .join(" · ")
      .slice(0, 400);
    return {
      ...company,
      hits,
      sourceCount,
      professionalConnection: false,
      evidenceLevel: hits.length > 0 ? ("strong" as const) : ("limited" as const),
      matchNote: relation || company.matchNote,
    };
  });
  return rankFound(next);
}

export function lookupFoundOutcome(freshCount: number): "ready" | "fill" | "find" {
  if (freshCount >= FOUND_LOOKUP_COUNT) return "ready";
  if (freshCount > 0) return "fill";
  return "find";
}

type FoundView = PartnerCompanyView & {
  phone?: string;
  email?: string;
  localAuthenticity?: { verdict?: string } | null;
};

function directoryFact(fact: PartnerFact): boolean {
  const host = websiteHost(fact.sourceUrl);
  if (host && nationalDirectoryHost(host)) return true;
  return DIRECTORY_WORD.test(`${fact.sourceName ?? ""}\n${fact.sourceUrl}`);
}

function ownSiteFact(fact: PartnerFact, website?: string): boolean {
  const own = website ? websiteHost(website) : null;
  const host = websiteHost(fact.sourceUrl);
  if (!own || !host) return false;
  return host === own || host.endsWith(`.${own}`) || own.endsWith(`.${host}`);
}

const LEGACY_PAGE_KINDS = new Set([
  "website",
  "ov",
  "sport",
  "festivity",
  "professional",
  "local_org",
]);

const LOCAL_FACT_KINDS = new Set(["ov", "sport", "festivity", "local_org"]);

function factStillFresh(fact: PartnerFact, now: number): boolean {
  const expires = Date.parse(fact.expiresAt);
  return Number.isFinite(expires) && expires > now;
}

/** A stored fact that may back a public label. A model claim and a directory never do. */
export function factCountsForCache(
  fact: PartnerFact,
  website?: string,
  now = Date.now(),
): boolean {
  if (!factStillFresh(fact, now)) return false;
  if (fact.verification === "model_claim") return false;
  if (fact.kind === "search" || fact.kind === "list_mention") return false;
  if (directoryFact(fact)) return false;
  const legacy =
    fact.verification == null && LEGACY_PAGE_KINDS.has(fact.kind);
  const fetched = fact.verification === "page_fetched" && fact.kind !== "rdap";
  const confirmed = fact.verification === "rdap_confirmed" && fact.kind === "rdap";
  if (!legacy && !fetched && !confirmed) return false;
  if (fact.kind === "branche" && fact.verification !== "page_fetched") return false;
  if (
    (LOCAL_FACT_KINDS.has(fact.kind) ||
      fact.kind === "professional" ||
      fact.kind === "branche") &&
    ownSiteFact(fact, website)
  ) {
    return false;
  }
  return true;
}

export function cacheableFacts(
  trust: PartnerTrust | undefined,
  website?: string,
  now = Date.now(),
): PartnerFact[] {
  return (trust?.facts ?? []).filter((fact) => factCountsForCache(fact, website, now));
}

function storedMatchNote(trust: PartnerTrust, facts: readonly PartnerFact[]): string {
  const note = trust.matchNote?.trim() ?? "";
  if (note && !DIRECTORY_WORD.test(note)) return note;
  const names = facts
    .map((fact) => fact.sourceName?.trim())
    .filter((name): name is string => Boolean(name));
  return names.join(" · ") || "Gevonden via een lokale vermelding.";
}

export function selectFreshFound(
  companies: readonly FoundView[],
  query: { tradeId: string; postcode4?: string; gemeente?: string },
  now = Date.now(),
): FoundView[] {
  return companies
    .filter((company) => {
      const trust = company.partnerTrust;
      if (!trust || trust.status !== "gevonden" || trust.tradeId !== query.tradeId)
        return false;
      if (trust.score < 1) return false;
      if (company.localAuthenticity?.verdict === "fake_local") return false;
      if (!placeMatchesTrust(trust, query)) return false;
      return cacheableFacts(trust, company.website_url, now).length > 0;
    })
    .sort(
      (a, b) =>
        (b.partnerTrust?.score ?? 0) - (a.partnerTrust?.score ?? 0) ||
        a.name.localeCompare(b.name, "nl"),
    );
}

function roundScore(value: number): number {
  const clamped = Math.min(100, Math.max(0, value));
  return Math.round(clamped * 10) / 10;
}

function domainAgeFromFact(fact: PartnerFact): number {
  const age = fact.extra?.domainAgeYears;
  return typeof age === "number" && Number.isFinite(age) ? age : FOUND_MIN_DOMAIN_YEARS;
}

export type DerivedPublicCard = {
  status: "gevonden" | "geverifieerd" | "lokaal_verbonden";
  badges: HhhShortlistCompany["badges"];
  score: number;
  sourceCount: number;
  evidence: HhhShortlistCompany["evidence"];
};

/**
 * Status, badges, score and evidence are a function of stored facts.
 * A cache hit and a fresh run of the same facts therefore publish the same card.
 */
export function derivePublicCard(args: {
  facts: readonly PartnerFact[];
  website?: string;
  address?: string;
  place?: string;
  riskFlags?: readonly string[];
  serviceMatched?: boolean;
  recommended?: boolean;
  /** A family firm with a street and a direct number, and no site of its own. */
  phoneListed?: boolean;
  now?: number;
}): DerivedPublicCard | null {
  const now = args.now ?? Date.now();
  const facts = args.facts.filter((fact) => factCountsForCache(fact, args.website, now));
  if (facts.length === 0) {
    if (!args.phoneListed || !hasStreetAddress(args.address ?? "", args.place ?? "")) return null;
    return {
      status: "gevonden",
      badges: ["adres_aanwezig", "beperkt_bewijs"],
      score: roundScore(0.6),
      sourceCount: 1,
      evidence: [],
    };
  }
  const local = facts.filter((fact) => LOCAL_FACT_KINDS.has(fact.kind));
  const branche = facts.filter((fact) => fact.kind === "branche");
  const rdap = facts.filter(
    (fact) => fact.kind === "rdap" && fact.verification === "rdap_confirmed",
  );
  const website = facts.some((fact) => fact.kind === "website");
  const status: DerivedPublicCard["status"] =
    local.length > 0 || branche.length > 0
      ? "lokaal_verbonden"
      : rdap.length > 0
        ? "geverifieerd"
        : "gevonden";
  const badges: HhhShortlistCompany["badges"] = [];
  if (website) badges.push("website_bevestigd");
  if (rdap.length > 0) badges.push("domein_geverifieerd");
  if (hasStreetAddress(args.address ?? "", args.place ?? "")) badges.push("adres_aanwezig");
  if (args.serviceMatched) badges.push("klus_match");
  if (local.length > 0) badges.push("lokaal_verbonden");
  if (branche.length > 0) badges.push("branche_lid");
  if (rdap.length === 0 && local.length === 0 && branche.length === 0) {
    badges.push("beperkt_bewijs");
  }
  if ((args.riskFlags ?? []).some((flag) => flag.trim())) badges.push("risicosignaal");
  if (args.recommended) badges.push("aanbevolen");
  const oldest = rdap.reduce((age, fact) => Math.max(age, domainAgeFromFact(fact)), 0);
  const extraBands = rdap.length > 0 ? Math.max(0, Math.floor((oldest - 5) / 5)) : 0;
  const rdapPoints = rdap.length > 0 ? 0.3 + Math.min(0.5, extraBands * 0.1) : 0;
  const score = roundScore(
    0.5 +
      (website ? 0.3 : 0) +
      rdapPoints +
      (local.length > 0 ? 0.7 : 0) +
      (branche.length > 0 ? 0.4 : 0) +
      (args.serviceMatched ? 0.2 : 0) +
      (badges.includes("adres_aanwezig") ? 0.1 : 0) -
      (badges.includes("risicosignaal") ? 0.5 : 0),
  );
  const evidence = facts
    .filter(
      (fact) =>
        LOCAL_FACT_KINDS.has(fact.kind) ||
        fact.kind === "branche" ||
        fact.kind === "professional",
    )
    .map((fact) => ({
      kind: fact.kind,
      sourceName: fact.sourceName,
      url: fact.sourceUrl,
      observedAt: fact.observedAt,
    }));
  return {
    status,
    badges: badges.slice(0, 8),
    score,
    sourceCount: Math.max(1, Math.min(FOUND_SOURCE_CAP, new Set(facts.map((fact) => fact.kind)).size)),
    evidence,
  };
}

export function cardFromFound(args: {
  id: string;
  row: GeminiFoundCompany;
  place: string;
  tradeId: TradeId;
  observedAt: string;
}): HhhShortlistCompany | null {
  const derived = derivePublicCard({
    facts: foundFacts(args.row, args.observedAt),
    website: args.row.website,
    address: args.row.address,
    place: args.place,
    riskFlags: args.row.riskFlags,
    serviceMatched: args.row.serviceMatch?.matched === true,
    phoneListed: phoneAndStreet(args.row),
    now: Date.parse(args.observedAt),
  });
  if (!derived) return null;
  return HhhShortlistCompanySchema.parse({
    id: args.id,
    name: args.row.name,
    place: args.place,
    website: args.row.website,
    phone: args.row.phone || undefined,
    email: args.row.email || undefined,
    contactUrl: args.row.email?.trim()
      ? undefined
      : publicHttpUrl(args.row.contactUrl) ?? publicHttpUrl(args.row.website),
    tradeId: args.tradeId,
    tradeLabel: tradeLabel(args.tradeId),
    status: derived.status,
    badges: derived.badges,
    sourceCount: derived.sourceCount,
    score: derived.score,
    matchNote: args.row.matchNote,
    evidence: derived.evidence,
  });
}

export function cardFromStoredFound(
  company: FoundView & { address?: string },
  place: string,
  now = Date.now(),
): HhhShortlistCompany | null {
  const trust = company.partnerTrust;
  if (!trust || trust.status !== "gevonden") return null;
  if (company.localAuthenticity?.verdict === "fake_local") return null;
  const trade = TradeIdSchema.safeParse(trust.tradeId);
  if (!trade.success) return null;
  const facts = cacheableFacts(trust, company.website_url, now);
  const derived = derivePublicCard({
    facts,
    website: company.website_url,
    address: company.address,
    place,
    serviceMatched: trust.serviceMatch?.matched === true,
    recommended: Boolean(trust.recommendedAt),
    now,
  });
  if (!derived) return null;
  const proof = facts.filter(
    (fact) => LOCAL_FACT_KINDS.has(fact.kind) || fact.kind === "branche" || fact.kind === "professional",
  );
  return HhhShortlistCompanySchema.parse({
    id: company.id,
    name: company.name,
    place: place || trust.woonplaats || trust.gemeente || trust.postcode4 || "NL",
    website: company.website_url ?? "",
    phone: company.phone || undefined,
    email: company.email || undefined,
    contactUrl: company.email?.trim() ? undefined : publicHttpUrl(company.website_url),
    tradeId: trade.data,
    tradeLabel: tradeLabel(trade.data),
    status: derived.status,
    badges: derived.badges,
    sourceCount: derived.sourceCount,
    score: derived.score,
    matchNote: storedMatchNote(trust, proof.length > 0 ? proof : facts),
    evidence: derived.evidence,
  });
}

export function foundFacts(row: GeminiFoundCompany, observedAt: string): PartnerFact[] {
  const facts: PartnerFact[] = row.hits.map((hit) => ({
    kind: hit.kind === "search" ? "search" : hit.kind,
    sourceUrl: hit.url,
    sourceName: hit.sourceName,
    observedAt,
    expiresAt: factExpiry(observedAt),
    verification: hit.kind === "search" ? ("model_claim" as const) : ("page_fetched" as const),
    ...(hit.relation ? { claim: hit.relation } : {}),
    ...(hit.extra ? { extra: hit.extra } : {}),
  }));
  const website = canonicalWebsite(row.website);
  if (website) {
    facts.push({
      kind: "website",
      sourceUrl: website,
      sourceName: row.name,
      observedAt,
      expiresAt: factExpiry(observedAt),
      verification: "page_fetched",
      claim: "homepage gelezen, naam aanwezig",
    });
  }
  const host = website ? websiteHost(website) : null;
  if (host && row.domainAgeYears != null && row.domainAgeYears >= FOUND_MIN_DOMAIN_YEARS) {
    facts.push({
      kind: "rdap",
      sourceUrl: `https://rdap.org/domain/${host}`,
      sourceName: "rdap.org",
      observedAt,
      expiresAt: factExpiry(observedAt),
      verification: "rdap_confirmed",
      claim: "domeinleeftijd bevestigd",
      extra: { domainAgeYears: row.domainAgeYears },
    });
  }
  return facts;
}
