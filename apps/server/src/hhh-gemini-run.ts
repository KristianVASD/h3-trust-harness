import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CompanySchema,
  HhhPublicShortlistSchema,
  GeminiEvidenceResultSchema,
  GeminiLandscapeSchema,
  GeminiReviewSchema,
  applyReviewDecision,
  applyShortlistGates,
  cardFromFound,
  cardFromStoredFound,
  companyNameOnPage,
  companyNeedsReview,
  domainAgeYears,
  dropWithoutProof,
  foldTradeLabel,
  freshCategoryCheck,
  landingOrigin,
  lookupFoundOutcome,
  nationalDirectoryHost,
  publicHttpUrl,
  registrationMillis,
  rosterOptOutKeys,
  selectFreshFound,
  storedServiceCoversJob,
  jobSpecialisationIds,
  tradeById,
  tradeLabel,
  websiteHost,
  type GeminiFoundCompany,
  type GeminiCandidate,
  type GeminiEvidenceResult,
  type GeminiLandscape,
  type GeminiReview,
  type GeminiUsage,
  type HhhPublicShortlist,
  type LocalOrganizationSeed,
  type RosterMembership,
  type TradeId,
} from "@h3-trust/schema";
import { findLocalCompanies, findMissingWebsites, reviewGeminiCompanies } from "./hhh-gemini-search.js";
import { loadPlaceRoster, readPlaceRoster, updatePlaceRoster } from "./place-roster.js";
import { confirmPointers } from "./hhh-verify.js";
import { fetchPage } from "./address-search-fetch.js";
import { fillCandidateContacts, screenCandidateSites } from "./site-contact.js";
import { getPartnerJob, isShortlistResult, savePartnerJob } from "./hhh-shortlist-jobs.js";
import {
  loadFoundCompaniesForPlace,
  storeFoundCompanies,
} from "./hhh-shortlist-persist.js";
import type { PlaceCellStore } from "./place-cell-store.js";
import type { Store } from "@h3-trust/store";

const STALE_MS = 90_000;
/** A search that has not finished its review by then fails empty. */
const SEARCH_BUDGET_MS = 3 * 60 * 1000;

type GeminiStage =
  | "lookup"
  | "find"
  | "fill"
  | "check"
  | "sources"
  | "candidateEvidence"
  | "sourceCandidates"
  | "review"
  | "mentions"
  | "store"
  | "done";

type GeminiPayload = {
  route: "gemini-found";
  requestId: string;
  postcode4?: string;
  gemeente?: string;
  woonplaats?: string;
  placeLabel: string;
  lat: number;
  lon: number;
  tradeId: TradeId;
  elementCodes: string[];
  jobText: string;
  strictServiceMatch: boolean;
  context?: {
    placeLabel: string;
    postcode4?: string;
    gemeente?: string;
    woonplaats?: string;
    lat: number;
    lon: number;
    tradeId: string;
    tradeLabel: string;
    elementCodes: string[];
    jobText: string;
    serviceKeywords: string[];
  };
  rosterFresh?: boolean;
  rosterOrganizations?: number;
  stage: GeminiStage;
  /** Set when the job is created. The three-minute clock starts here. */
  startedAt?: string;
  lock?: string;
  lockAt?: string;
  candidates: GeminiCandidate[];
  landscape: GeminiLandscape;
  evidence: GeminiEvidenceResult;
  review: GeminiReview;
  tokenUsage: GeminiUsage;
  found: GeminiFoundCompany[];
  drops: string[];
  findSkips: string[];
  findRaw?: string;
  findAttempts: number;
  findCitations: string[];
  localOrganizations: LocalOrganizationSeed[];
  fromCache: boolean;
  progress: string[];
  lastError?: string;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readContext(value: unknown): GeminiPayload["context"] {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  const tradeId = asString(row.tradeId);
  const placeLabel = asString(row.placeLabel);
  if (!tradeId || !placeLabel) return undefined;
  return {
    placeLabel,
    postcode4: asString(row.postcode4),
    gemeente: asString(row.gemeente),
    woonplaats: asString(row.woonplaats),
    lat: typeof row.lat === "number" ? row.lat : 0,
    lon: typeof row.lon === "number" ? row.lon : 0,
    tradeId,
    tradeLabel: asString(row.tradeLabel) ?? tradeLabel(tradeId),
    elementCodes: Array.isArray(row.elementCodes)
      ? row.elementCodes.filter((code): code is string => typeof code === "string").slice(0, 12)
      : [],
    jobText: asString(row.jobText) ?? "",
    serviceKeywords: Array.isArray(row.serviceKeywords)
      ? row.serviceKeywords
          .filter((word): word is string => typeof word === "string")
          .slice(0, 12)
      : [],
  };
}

function readOrganizations(value: unknown): LocalOrganizationSeed[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const name = asString(row.name);
    const url = asString(row.url);
    const kind = asString(row.kind);
    if (!name || !url) return [];
    if (kind !== "ov" && kind !== "sport" && kind !== "festivity" && kind !== "branche") return [];
    return [{ name, url, kind, publicPage: asString(row.publicPage) ?? url }];
  });
}

function readCandidates(value: unknown): GeminiCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const name = asString(row.name);
    if (!name) return [];
    return [
      {
        name,
        website: asString(row.website) ?? "",
        address: asString(row.address) ?? "",
        phone: asString(row.phone) ?? "",
        email: asString(row.email) ?? "",
        contactUrl: publicHttpUrl(asString(row.contactUrl)),
        candidateBasis: Array.isArray(row.candidateBasis)
          ? row.candidateBasis.filter((item): item is string => typeof item === "string")
          : [],
        riskFlags: Array.isArray(row.riskFlags)
          ? row.riskFlags.filter((item): item is string => typeof item === "string")
          : [],
      },
    ];
  });
}

function addUsage(payload: GeminiPayload, usage: GeminiUsage): void {
  payload.tokenUsage = {
    promptTokens: payload.tokenUsage.promptTokens + usage.promptTokens,
    completionTokens: payload.tokenUsage.completionTokens + usage.completionTokens,
    totalTokens: payload.tokenUsage.totalTokens + usage.totalTokens,
  };
}

export function readGeminiPayload(raw: Record<string, unknown>): GeminiPayload | null {
  if (raw.route !== "gemini-found") return null;
  const tradeId = asString(raw.tradeId);
  if (!tradeId) throw new Error("Shortlist job is missing a trade");
  const stages: GeminiStage[] = [
    "lookup",
    "find",
    "fill",
    "check",
    "sources",
    "candidateEvidence",
    "sourceCandidates",
    "review",
    "mentions",
    "store",
    "done",
  ];
  const legacyStage = raw.stage === "gate" ? "check" : raw.stage;
  const stage = stages.includes(legacyStage as GeminiStage)
    ? (legacyStage as GeminiStage)
    : "lookup";
  const landscape = GeminiLandscapeSchema.safeParse(raw.landscape);
  const evidence = GeminiEvidenceResultSchema.safeParse(raw.evidence);
  const review = GeminiReviewSchema.safeParse(raw.review);
  const usage =
    raw.tokenUsage && typeof raw.tokenUsage === "object"
      ? (raw.tokenUsage as Record<string, unknown>)
      : {};
  return {
    route: "gemini-found",
    requestId: asString(raw.requestId) ?? "",
    postcode4: asString(raw.postcode4),
    gemeente: asString(raw.gemeente),
    woonplaats: asString(raw.woonplaats),
    placeLabel: asString(raw.placeLabel) ?? "NL",
    lat: typeof raw.lat === "number" ? raw.lat : 0,
    lon: typeof raw.lon === "number" ? raw.lon : 0,
    tradeId: tradeId as TradeId,
    elementCodes: Array.isArray(raw.elementCodes)
      ? raw.elementCodes.filter((code): code is string => typeof code === "string")
      : [],
    jobText: asString(raw.jobText) ?? "",
    strictServiceMatch: raw.strictServiceMatch === true,
    context: readContext(raw.context),
    rosterFresh: raw.rosterFresh === true ? true : raw.rosterFresh === false ? false : undefined,
    rosterOrganizations:
      typeof raw.rosterOrganizations === "number" ? raw.rosterOrganizations : undefined,
    stage,
    startedAt: asString(raw.startedAt),
    lock: asString(raw.lock),
    lockAt: asString(raw.lockAt),
    candidates: readCandidates(raw.candidates),
    landscape: landscape.success ? landscape.data : { sources: [] },
    evidence: evidence.success ? evidence.data : { companies: [] },
    review: review.success ? review.data : { companies: [] },
    tokenUsage: {
      promptTokens: typeof usage.promptTokens === "number" ? usage.promptTokens : 0,
      completionTokens:
        typeof usage.completionTokens === "number" ? usage.completionTokens : 0,
      totalTokens: typeof usage.totalTokens === "number" ? usage.totalTokens : 0,
    },
    found: Array.isArray(raw.found) ? (raw.found as GeminiFoundCompany[]) : [],
    drops: Array.isArray(raw.drops)
      ? raw.drops.filter((item): item is string => typeof item === "string")
      : [],
    findSkips: Array.isArray(raw.findSkips)
      ? raw.findSkips
          .filter((item): item is string => typeof item === "string")
          .slice(0, 12)
      : [],
    findRaw: asString(raw.findRaw)?.slice(0, 500),
    findAttempts: typeof raw.findAttempts === "number" && raw.findAttempts > 0 ? raw.findAttempts : 0,
    findCitations: Array.isArray(raw.findCitations)
      ? raw.findCitations.filter((item): item is string => typeof item === "string").slice(0, 20)
      : [],
    localOrganizations: readOrganizations(raw.localOrganizations),
    fromCache: raw.fromCache === true,
    progress: Array.isArray(raw.progress)
      ? raw.progress.filter((item): item is string => typeof item === "string").slice(-30)
      : [],
    lastError: asString(raw.lastError),
  };
}

function note(payload: GeminiPayload, message: string): void {
  payload.progress = [...payload.progress, message].slice(-30);
}

function canRun(payload: GeminiPayload, incoming?: string): boolean {
  const at = payload.lockAt ? Date.parse(payload.lockAt) : Number.NaN;
  const fresh =
    Boolean(payload.lock) && Number.isFinite(at) && Date.now() - at < STALE_MS;
  if (!fresh) return true;
  return Boolean(incoming) && incoming === payload.lock;
}

function placeQuery(payload: GeminiPayload) {
  return {
    tradeId: payload.tradeId,
    postcode4: payload.postcode4,
    gemeente: payload.gemeente,
  };
}

async function fillStoredContacts(
  store: Store,
  companies: Array<{ name: string; website_url?: string; phone?: string; email?: string }>,
): Promise<number> {
  const missing = companies.filter((company) => !company.email?.trim() && company.website_url);
  if (missing.length === 0) return 0;
  const filled = await fillCandidateContacts(
    missing.map((company) => ({
      name: company.name,
      website: company.website_url ?? "",
      address: "",
      phone: company.phone ?? "",
      email: "",
    })),
    { companies: [] },
  ).catch(() => null);
  if (!filled) return 0;
  const observedAt = new Date().toISOString();
  let count = 0;
  for (let index = 0; index < missing.length; index += 1) {
    const email = filled.candidates[index]?.email.trim();
    if (!email) continue;
    const company = missing[index]!;
    company.email = email;
    count += 1;
    const next = CompanySchema.safeParse({ ...company, email, updatedAt: observedAt });
    if (next.success) await store.upsert("companies", next.data).catch(() => undefined);
  }
  return count;
}

function jobQuery(payload: GeminiPayload): {
  tradeId: TradeId;
  jobText: string;
  elementCodes: string[];
} {
  return {
    tradeId: payload.tradeId,
    jobText: payload.context?.jobText || payload.jobText,
    elementCodes:
      payload.context?.elementCodes && payload.context.elementCodes.length > 0
        ? payload.context.elementCodes
        : payload.elementCodes,
  };
}

function firmCoversJob(
  payload: GeminiPayload,
  company: { partnerTrust?: { elementCodes?: string[]; serviceMatch?: { matched: boolean; keywordsChecked?: string[] } } },
): boolean {
  const job = jobQuery(payload);
  return storedServiceCoversJob({
    tradeId: job.tradeId,
    jobText: job.jobText,
    elementCodes: job.elementCodes,
    storedElementCodes: company.partnerTrust?.elementCodes,
    serviceMatch: company.partnerTrust?.serviceMatch,
  });
}

async function storedCards(
  store: Store,
  payload: GeminiPayload,
): Promise<HhhPublicShortlist["companies"]> {
  const companies = await loadFoundCompaniesForPlace(store, placeQuery(payload));
  const fresh = selectFreshFound(companies, placeQuery(payload)).filter((company) =>
    firmCoversJob(payload, company),
  );
  return fresh.flatMap((company) => {
    const card = cardFromStoredFound(company, payload.placeLabel);
    return card ? [card] : [];
  });
}

async function lookup(
  store: Store,
  admin: SupabaseClient,
  payload: GeminiPayload,
  setPublic: (result: HhhPublicShortlist) => void,
): Promise<"continue" | "ready"> {
  let localCheckFresh = false;
  if (payload.postcode4) {
    const roster = await readPlaceRoster(admin, payload.postcode4);
    payload.rosterFresh = roster.fresh;
    payload.rosterOrganizations = roster.organizations;
    const row = await loadPlaceRoster(admin, payload.postcode4, false);
    localCheckFresh = freshCategoryCheck(row, payload.tradeId);
    note(
      payload,
      roster.fresh
        ? `Place roster is fresh with ${roster.organizations} organisations.`
        : "No fresh place roster.",
    );
  }
  let cards: HhhPublicShortlist["companies"] = [];
  try {
    const companies = await loadFoundCompaniesForPlace(store, placeQuery(payload));
    const stored = selectFreshFound(companies, placeQuery(payload));
    const fresh = stored.filter(
      (company) =>
        firmCoversJob(payload, company) &&
        (!payload.strictServiceMatch || company.partnerTrust?.serviceMatch?.matched === true),
    );
    const skipped = stored.length - fresh.length;
    if (skipped > 0) {
      note(
        payload,
        skipped === 1
          ? "Left 1 stored company out. It does not match this job."
          : `Left ${skipped} stored companies out. They do not match this job.`,
      );
    }
    const filledEmails = await fillStoredContacts(store, fresh);
    if (filledEmails > 0) {
      note(payload, `Site contact filled ${filledEmails} stored public email${filledEmails === 1 ? "" : "s"}.`);
    }
    cards = fresh.flatMap((company) => {
      const card = cardFromStoredFound(company, payload.placeLabel);
      return card ? [card] : [];
    });
  } catch {
    note(payload, "Stored companies could not be read. Starting live candidate discovery.");
    payload.stage = "find";
    return "continue";
  }
  const outcome = lookupFoundOutcome(cards.length);
  if (outcome === "ready") {
    payload.fromCache = true;
    payload.stage = "done";
    note(payload, `Found ${cards.length} fresh local companies for this place. Returning those.`);
    setPublic(
      HhhPublicShortlistSchema.parse({ fromCache: true, companies: publishCards(cards) }),
    );
    return "ready";
  }
  if (cards.length > 0) payload.fromCache = true;
  if (localCheckFresh) {
    payload.stage = "fill";
    note(
      payload,
      cards.length > 0
        ? `Local check is still fresh with ${cards.length} companies. Searching for more.`
        : "Local check is still fresh and found none. Searching nearby firms for the job.",
    );
    return "continue";
  }
  payload.stage = "find";
  note(
    payload,
    cards.length > 0
      ? `Found ${cards.length} stored companies. Searching for a local tie.`
      : "No complete local shortlist yet. Starting live candidate discovery.",
  );
  return "continue";
}

function cardsForPartner(
  rows: readonly GeminiFoundCompany[],
  place: string,
  tradeId: TradeId,
): HhhPublicShortlist {
  const observedAt = new Date().toISOString();
  const cards = rows.flatMap((row) => {
    const card = cardFromFound({
      id: randomUUID(),
      row,
      place,
      tradeId,
      observedAt,
    });
    return card ? [card] : [];
  });
  return HhhPublicShortlistSchema.parse({
    fromCache: false,
    companies: publishCards(cards),
  });
}

function publishHeld(payload: GeminiPayload): HhhPublicShortlist {
  payload.stage = "done";
  const listed = cardsForPartner(payload.found, payload.placeLabel, payload.tradeId);
  note(payload, `Returning ${listed.companies.length} reviewed companies.`);
  return listed;
}

function noteCutOff(payload: GeminiPayload, label: string, cutOff: boolean): void {
  if (cutOff) note(payload, `${label} reply was incomplete.`);
}

function searchPlace(payload: GeminiPayload): string {
  return [payload.placeLabel, payload.postcode4].filter(Boolean).join(" ");
}

function searchExpired(payload: GeminiPayload): boolean {
  const start = Date.parse(payload.startedAt ?? "");
  return Number.isFinite(start) && Date.now() - start > SEARCH_BUDGET_MS;
}

type FindResult = Awaited<ReturnType<typeof findLocalCompanies>>;
type FindCompanies = (args: {
  tradeLabel: string;
  jobText: string;
  place: string;
  serviceKeywords?: readonly string[];
  round?: "local" | "fill";
  excludeNames?: readonly string[];
}) => Promise<
  Omit<FindResult, "citations" | "organizations"> & {
    citations?: string[];
    organizations?: LocalOrganizationSeed[];
  }
>;
type ScreenSites = typeof screenCandidateSites;
type ReviewCompanies = typeof reviewGeminiCompanies;

function tradeWords(payload: GeminiPayload): string[] {
  const trade = tradeById(payload.tradeId);
  return [
    tradeLabel(payload.tradeId),
    ...(trade?.aliases ?? []),
    ...(payload.context?.serviceKeywords ?? []),
  ];
}

function firmKey(name: string): string {
  return foldTradeLabel(name);
}

function mergeFirms(
  previous: readonly GeminiFoundCompany[],
  added: readonly GeminiFoundCompany[],
): GeminiFoundCompany[] {
  const seen = new Set(previous.map((row) => firmKey(row.name)));
  const extra = added.filter((row) => {
    const key = firmKey(row.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...previous, ...extra];
}

async function rememberLocalCheck(
  admin: SupabaseClient,
  payload: GeminiPayload,
): Promise<void> {
  const ok = await updatePlaceRoster(admin, {
    postcode4: payload.postcode4,
    gemeente: payload.gemeente,
    placeLabel: payload.placeLabel,
    seeds: payload.localOrganizations,
    memberships: rosterMemberships(payload.found),
    categoryCheck: { tradeId: payload.tradeId },
  });
  if (!ok) note(payload, "Place roster was not updated.");
}

async function askFind(
  payload: GeminiPayload,
  findCompanies: FindCompanies,
  round: "local" | "fill",
  excludeNames: readonly string[],
): Promise<boolean> {
  payload.findAttempts = (payload.findAttempts ?? 0) + 1;
  note(
    payload,
    round === "local"
      ? "Searching club and association pages for this trade."
      : "Searching nearby firms for the job.",
  );
  const found = await findCompanies({
    tradeLabel: tradeLabel(payload.tradeId),
    jobText: payload.jobText,
    place: searchPlace(payload),
    serviceKeywords: payload.context?.serviceKeywords ?? [],
    round,
    excludeNames,
  });
  addUsage(payload, found.usage);
  const excluded = new Set(excludeNames.map((name) => firmKey(name)));
  payload.candidates = found.companies.filter((row) => !excluded.has(firmKey(row.name)));
  payload.findSkips = found.skipped;
  payload.findRaw = found.raw || undefined;
  payload.findCitations = found.citations ?? [];
  const seenOrg = new Set(payload.localOrganizations.map((org) => org.url));
  payload.localOrganizations = [
    ...payload.localOrganizations,
    ...(found.organizations ?? []).filter((org) => !seenOrg.has(org.url)),
  ];
  note(
    payload,
    found.parsed
      ? `Find step kept ${payload.candidates.length} companies${found.skipped.length ? `, skipped ${found.skipped.length}` : ""}.`
      : "Find step reply was not usable JSON.",
  );
  noteCutOff(payload, "Find", found.cutOff);
  return found.parsed;
}

function localFirm(row: GeminiFoundCompany): boolean {
  return row.hits.some(
    (hit) =>
      hit.kind === "local_org" ||
      hit.kind === "ov" ||
      hit.kind === "sport" ||
      hit.kind === "festivity",
  );
}

async function openLandingHomes(
  candidates: readonly GeminiCandidate[],
  place: string,
  fetchMention: FetchMention,
): Promise<GeminiCandidate[]> {
  return Promise.all(
    candidates.map(async (candidate) => {
      const origin = landingOrigin(candidate.website, place);
      if (!origin) return candidate;
      let page: Awaited<ReturnType<FetchMention>> | null = null;
      try {
        page = await fetchMention(origin);
      } catch {
        page = null;
      }
      if (!page?.ok || !companyNameOnPage(candidate.name, page.text)) return candidate;
      return { ...candidate, website: origin };
    }),
  );
}

/** Site, domain age and pointer pages. A firm stays only with a verified fact. */
async function verifyCandidates(
  admin: SupabaseClient,
  payload: GeminiPayload,
  screenSites: ScreenSites,
  readAge: ReadDomainAge,
  fetchMention: FetchMention,
): Promise<boolean> {
  const screened = await screenSites(payload.candidates, payload.evidence, fetchPage, {
    keywords: payload.context?.serviceKeywords ?? [],
  });
  payload.candidates = screened.candidates;
  payload.drops = [...payload.drops, ...screened.drops];
  if (screened.filled > 0 || screened.contactOnly > 0) {
    note(
      payload,
      `Site contact filled ${screened.filled} public email${screened.filled === 1 ? "" : "s"} and left ${screened.contactOnly} contact page${screened.contactOnly === 1 ? "" : "s"}.`,
    );
  }
  const roster = payload.postcode4
    ? await loadPlaceRoster(admin, payload.postcode4, true)
    : null;
  payload.candidates = await confirmPointers(
    payload.candidates,
    rosterOptOutKeys(roster),
    fetchMention,
  );
  payload.candidates = await openLandingHomes(
    payload.candidates,
    payload.placeLabel,
    fetchMention,
  );
  const gatedEmpty = await gateCandidates(payload, readAge);
  if (!gatedEmpty) {
    const proved = dropWithoutProof(payload.found);
    payload.drops = [...payload.drops, ...proved.dropped];
    payload.found = proved.kept;
    payload.candidates = proved.kept;
  }
  if (payload.found.length === 0) {
    note(payload, "No company kept a verified fact.");
    return true;
  }
  const doubt = payload.found.filter((company) => companyNeedsReview(company)).length;
  note(
    payload,
    doubt > 0
      ? `${payload.found.length} companies have a verified fact. ${doubt} still need a review.`
      : `${payload.found.length} companies have a verified fact.`,
  );
  return false;
}

export function candidateBatches(
  candidates: readonly GeminiCandidate[],
): [GeminiCandidate[], GeminiCandidate[]] {
  return [candidates.slice(0, 5), candidates.slice(5, 10)];
}

type ReadDomainAge = (host: string) => Promise<number | null>;
type FetchMention = (
  url: string,
) => Promise<{ url: string; ok: boolean; status: number; html: string; text: string }>;
type LookupWebsites = (args: {
  place: string;
  names: readonly string[];
}) => Promise<{ sites: { name: string; website: string }[]; usage: GeminiUsage }>;

const LEAD_HOST = /(?:^|\.)(?:werkspot|trustoo|zoofy|vergelijk)\.nl$/i;

function sameFirm(left: string, right: string): boolean {
  const a = foldTradeLabel(left);
  const b = foldTradeLabel(right);
  return Boolean(a) && a === b;
}

/** A missing website gets one lookup. The email is read from the page that names the firm. */
async function fillMissingWebsites(
  payload: GeminiPayload,
  lookup: LookupWebsites,
  fetchMention: FetchMention,
): Promise<void> {
  const missing = payload.found.filter((company) => !websiteHost(company.website));
  if (missing.length === 0) return;
  let proposed: { name: string; website: string }[] = [];
  try {
    const found = await lookup({
      place: payload.placeLabel,
      names: missing.map((company) => company.name),
    });
    addUsage(payload, found.usage);
    proposed = found.sites;
  } catch {
    note(payload, "Website lookup did not finish.");
    return;
  }
  const opened: GeminiFoundCompany[] = [];
  for (const company of payload.found) {
    if (websiteHost(company.website)) continue;
    const site = proposed.find((row) => sameFirm(row.name, company.name));
    const website = publicHttpUrl(site?.website);
    const host = website ? websiteHost(website) : null;
    if (!website || !host || nationalDirectoryHost(host) || LEAD_HOST.test(host)) continue;
    let page: Awaited<ReturnType<FetchMention>> | null = null;
    try {
      page = await fetchMention(website);
    } catch {
      page = null;
    }
    if (!page?.ok || !companyNameOnPage(company.name, page.text)) continue;
    company.website = website;
    opened.push(company);
  }
  if (opened.length === 0) return;
  const filled = await fillCandidateContacts(opened, payload.evidence, (url) => fetchMention(url));
  for (const company of opened) {
    const next = filled.candidates.find((row) => sameFirm(row.name, company.name));
    if (!next) continue;
    company.email = next.email;
    company.contactUrl = next.contactUrl;
  }
  note(
    payload,
    opened.length === 1
      ? "Website lookup filled 1 missing website."
      : `Website lookup filled ${opened.length} missing websites.`,
  );
}

async function readDomainAge(host: string): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(host)}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/rdap+json, application/json" },
    });
    if (!res.ok) return null;
    const registered = registrationMillis(await res.json());
    return registered == null ? null : domainAgeYears(registered);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function domainAges(
  candidates: readonly GeminiCandidate[],
  readAge: ReadDomainAge,
): Promise<Record<string, number | null>> {
  const hosts = [
    ...new Set(
      candidates.flatMap((candidate) => {
        const host = websiteHost(candidate.website);
        return host ? [host] : [];
      }),
    ),
  ];
  const rows = await Promise.all(
    hosts.map(async (host) => {
      try {
        return [host, await readAge(host)] as const;
      } catch {
        return [host, null] as const;
      }
    }),
  );
  return Object.fromEntries(rows);
}

/** True when every candidate was rejected. Survivors are stored on the payload. */
async function gateCandidates(
  payload: GeminiPayload,
  readAge: ReadDomainAge,
): Promise<boolean> {
  const gated = applyShortlistGates({
    candidates: payload.candidates,
    place: payload.placeLabel,
    domainAgeByHost: await domainAges(payload.candidates, readAge),
    tradeWords: tradeWords(payload),
  });
  payload.drops = [...payload.drops, ...gated.dropped];
  payload.found = gated.kept;
  payload.candidates = gated.kept;
  note(
    payload,
    gated.dropped.length
      ? `Code checks kept ${gated.kept.length} companies and dropped ${gated.dropped.length}.`
      : `Code checks kept ${gated.kept.length} companies.`,
  );
  return gated.kept.length === 0;
}

function provisionalList(
  payload: GeminiPayload,
  remembered: HhhPublicShortlist["companies"],
): HhhPublicShortlist {
  const observedAt = new Date().toISOString();
  const fresh = payload.found.flatMap((row) => {
    const card = cardFromFound({
      id: randomUUID(),
      row,
      place: payload.placeLabel,
      tradeId: payload.tradeId,
      observedAt,
    });
    return card ? [card] : [];
  });
  return HhhPublicShortlistSchema.parse({
    fromCache: false,
    companies: publishCards([...fresh, ...remembered]),
  });
}

async function finishWithoutNewFirms(
  store: Store,
  payload: GeminiPayload,
): Promise<{ outcome: "ready" | "no_results"; result: HhhPublicShortlist }> {
  const companies = publishCards(await rememberedCards(store, payload));
  payload.stage = "done";
  if (companies.length === 0) {
    note(payload, "No stored or new company passed the checks.");
    return {
      outcome: "no_results",
      result: HhhPublicShortlistSchema.parse({ fromCache: false, companies: [] }),
    };
  }
  payload.fromCache = true;
  note(
    payload,
    `No new firm passed the checks. Returning ${companies.length} companies already on file.`,
  );
  return {
    outcome: "ready",
    result: HhhPublicShortlistSchema.parse({ fromCache: true, companies }),
  };
}

function rosterMemberships(rows: readonly GeminiFoundCompany[]): RosterMembership[] {
  const out: RosterMembership[] = [];
  for (const row of rows) {
    for (const hit of row.hits) {
      if (
        hit.kind !== "local_org" &&
        hit.kind !== "branche" &&
        hit.kind !== "ov" &&
        hit.kind !== "sport" &&
        hit.kind !== "festivity"
      ) {
        continue;
      }
      out.push({
        orgUrl: hit.url,
        companyName: row.name,
        role: /sponsor/i.test(hit.relation) ? "sponsor" : "member",
      });
    }
  }
  return out;
}

/** Ask the model only about firms with a risk flag or thin evidence. A hard reason removes them. */
async function review(payload: GeminiPayload, reviewCompanies: ReviewCompanies): Promise<void> {
  const doubtful = payload.found.filter((company) => companyNeedsReview(company));
  if (doubtful.length === 0) {
    note(payload, "No doubtful company. Skipping review.");
    return;
  }
  try {
    const result = await reviewCompanies({
      place: payload.placeLabel,
      tradeLabel: tradeLabel(payload.tradeId),
      jobText: payload.jobText,
      candidates: doubtful,
      evidence: payload.evidence,
    });
    payload.review = result.review;
    addUsage(payload, result.usage);
    noteCutOff(payload, "Review", result.cutOff);
    const decided = applyReviewDecision(payload.found, payload.review);
    payload.drops = [...payload.drops, ...decided.dropped];
    payload.found = decided.kept;
    payload.candidates = decided.kept;
    note(
      payload,
      decided.dropped.length
        ? `Review kept ${decided.kept.length} companies and dropped ${decided.dropped.length}.`
        : `Review kept ${decided.kept.length} companies.`,
    );
  } catch {
    note(payload, "Review did not finish. Keeping the published companies.");
  }
}

async function rememberedCards(
  store: Store,
  payload: GeminiPayload,
): Promise<HhhPublicShortlist["companies"]> {
  try {
    return await storedCards(store, payload);
  } catch {
    return [];
  }
}

function publishCards(
  cards: HhhPublicShortlist["companies"],
): HhhPublicShortlist["companies"] {
  const seen = new Set<string>();
  const unique = cards.filter((card) => {
    const key = websiteHost(card.website) || foldTradeLabel(card.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const proved = (card: (typeof unique)[number]) =>
    card.status === "lokaal_verbonden" ? 1 : 0;
  const jobMatch = (card: (typeof unique)[number]) =>
    card.badges.includes("klus_match") ? 1 : 0;
  const site = (card: (typeof unique)[number]) => (card.website?.trim() ? 1 : 0);
  return unique
    .sort(
      (a, b) =>
        proved(b) - proved(a) ||
        jobMatch(b) - jobMatch(a) ||
        site(b) - site(a) ||
        (b.sourceCount ?? b.score) - (a.sourceCount ?? a.score),
    )
    .slice(0, 3);
}

async function storeFound(
  args: { store: Store; cells: PlaceCellStore },
  payload: GeminiPayload,
  setPublic: (result: HhhPublicShortlist) => void,
): Promise<void> {
  const observedAt = new Date().toISOString();
  const remembered = await rememberedCards(args.store, payload);
  if (payload.found.length === 0) {
    payload.stage = "done";
    const companies = publishCards(remembered);
    setPublic(HhhPublicShortlistSchema.parse({ fromCache: false, companies }));
    note(
      payload,
      companies.length > 0
        ? `No new firm passed the checks. Returning ${companies.length} companies already on file.`
        : "No company passed the checks.",
    );
    return;
  }
  const stored = await storeFoundCompanies({
    store: args.store,
    cells: args.cells,
    place: {
      postcode4: payload.postcode4,
      gemeente: payload.gemeente,
      woonplaats: payload.woonplaats,
      placeLabel: payload.placeLabel,
      lat: payload.lat,
      lon: payload.lon,
      tradeId: payload.tradeId,
    },
    serviceElementCodes: jobSpecialisationIds(jobQuery(payload)),
    rows: payload.found,
    observedAt,
  });
  payload.drops = [...payload.drops, ...stored.withheld];
  const fresh = payload.found.flatMap((row) => {
    const id = stored.ids.get(row.name);
    if (!id) return [];
    const card = cardFromFound({
      id,
      row,
      place: payload.placeLabel,
      tradeId: payload.tradeId,
      observedAt,
    });
    return card ? [card] : [];
  });
  const companies = publishCards([...fresh, ...remembered]);
  payload.stage = "done";
  setPublic(HhhPublicShortlistSchema.parse({ fromCache: false, companies }));
  note(payload, `Returning ${companies.length} companies.`);
}

/** Write the partner list once. A failed store still leaves that same list in place. */
async function commitSearchResult(
  args: { admin: SupabaseClient; store: Store; cells: PlaceCellStore; jobId: string },
  payload: GeminiPayload,
  sealed: HhhPublicShortlist,
  persistFound = true,
): Promise<HhhPublicShortlist> {
  payload.stage = "done";
  payload.lock = undefined;
  payload.lockAt = undefined;
  const saveReady = async (result: HhhPublicShortlist): Promise<void> => {
    payload.lock = undefined;
    payload.lockAt = undefined;
    await savePartnerJob(args.admin, {
      id: args.jobId,
      status: "ready",
      payload: { ...payload },
      publicResult: result,
    });
  };
  if (!persistFound) {
    await saveReady(sealed);
    return sealed;
  }
  try {
    const rosterOk = await updatePlaceRoster(args.admin, {
      postcode4: payload.postcode4,
      gemeente: payload.gemeente,
      placeLabel: payload.placeLabel,
      seeds: payload.localOrganizations,
      memberships: rosterMemberships(payload.found),
    });
    if (!rosterOk) note(payload, "Place roster was not updated.");
    let stored = sealed;
    await storeFound({ store: args.store, cells: args.cells }, payload, (next) => {
      stored = next;
    });
    await saveReady(stored);
    return stored;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Storing the firms failed";
    note(
      payload,
      `Saving the companies failed. The next request has to search live again. ${message}`,
    );
    payload.stage = "done";
    await saveReady(sealed);
    return sealed;
  }
}

/** A poll of a job that already has firms publishes them. It does not start another web search. */
export async function releaseHeldSearch(args: {
  admin: SupabaseClient;
  store: Store;
  cells: PlaceCellStore;
  job: { id: string; status: string; payload: Record<string, unknown> };
}): Promise<HhhPublicShortlist | null> {
  if (args.job.status === "ready" || args.job.status === "failed" || args.job.status === "no_results") {
    return null;
  }
  if (args.job.payload.route !== "gemini-found") return null;
  const payload = readGeminiPayload(args.job.payload);
  if (!payload || payload.stage !== "store" || payload.found.length === 0 || !canRun(payload)) {
    return null;
  }
  const listed = publishHeld(payload);
  return commitSearchResult(
    {
      admin: args.admin,
      store: args.store,
      cells: args.cells,
      jobId: args.job.id,
    },
    payload,
    listed,
  );
}

export async function runGeminiFoundSlice(args: {
  admin: SupabaseClient;
  store: Store;
  cells: PlaceCellStore;
  jobId: string;
  lock?: string;
  release?: boolean;
  findCompanies?: FindCompanies;
  screenSites?: ScreenSites;
  reviewCompanies?: ReviewCompanies;
  readDomainAge?: ReadDomainAge;
  fetchMention?: FetchMention;
  lookupWebsites?: LookupWebsites;
}): Promise<{ continue: boolean; lock?: string }> {
  const job = await getPartnerJob(args.admin, args.jobId);
  if (!job || job.status === "ready" || job.status === "failed" || job.status === "no_results") {
    return { continue: false };
  }
  const payload = readGeminiPayload(job.payload);
  if (!payload) return { continue: false };
  if (!canRun(payload, args.lock)) return { continue: false };
  const lock = randomUUID();
  payload.lock = lock;
  payload.lockAt = new Date().toISOString();
  let publicResult = isShortlistResult(job.public_result) ? job.public_result : null;
  await savePartnerJob(args.admin, {
    id: job.id,
    status: "running",
    payload: { ...payload },
    publicResult: null,
  });
  const saveNoResults = async (): Promise<void> => {
    payload.stage = "done";
    payload.lock = undefined;
    payload.lockAt = undefined;
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "no_results",
      payload: { ...payload },
      publicResult: HhhPublicShortlistSchema.parse({ fromCache: false, companies: [] }),
    });
  };
  try {
    if (!payload.startedAt) payload.startedAt = new Date().toISOString();
    if (payload.stage !== "store" && payload.stage !== "done" && searchExpired(payload)) {
      const remembered = await rememberedCards(args.store, payload);
      const listed =
        publicResult && publicResult.companies.length > 0
          ? publicResult
          : provisionalList(payload, remembered);
      if (listed.companies.length > 0) {
        note(payload, "The search reached three minutes. Returning the companies already found.");
        await commitSearchResult(args, payload, listed, payload.found.length > 0);
        return { continue: false };
      }
      note(payload, "The search ran for three minutes without a company to return.");
      await saveNoResults();
      return { continue: false };
    }
    publicResult = null;
    const findCompanies = args.findCompanies ?? findLocalCompanies;
    const screenSites = args.screenSites ?? screenCandidateSites;
    const reviewCompanies = args.reviewCompanies ?? reviewGeminiCompanies;
    const readAge = args.readDomainAge ?? readDomainAge;
    const fetchMention = args.fetchMention ?? ((url: string) => fetchPage(url, 8000));
    const lookupWebsites = args.lookupWebsites ?? findMissingWebsites;
    let outcome: "continue" | "ready" | "no_results" = "continue";
    const siteStage =
      payload.stage === "check" ||
      payload.stage === "sources" ||
      payload.stage === "candidateEvidence" ||
      payload.stage === "sourceCandidates";
    /** Companies stay off the partner response until this slice can return them once. */
    const releaseVerified = async (): Promise<void> => {
      await fillMissingWebsites(payload, lookupWebsites, fetchMention);
      if (payload.found.some((company) => companyNeedsReview(company))) {
        payload.stage = "review";
        note(payload, `Holding ${payload.found.length} companies for review.`);
        return;
      }
      publicResult = provisionalList(payload, await rememberedCards(args.store, payload));
      outcome = "ready";
    };
    if (payload.stage === "lookup") {
      outcome = await lookup(args.store, args.admin, payload, (next) => {
        publicResult = next;
      });
    } else if (payload.stage === "find" || (payload.stage === "sources" && payload.candidates.length === 0)) {
      await askFind(payload, findCompanies, "local", []);
      if (payload.candidates.length > 0) {
        await verifyCandidates(args.admin, payload, screenSites, readAge, fetchMention);
      }
      await rememberLocalCheck(args.admin, payload);
      const localCount = payload.found.filter((company) => localFirm(company)).length;
      payload.stage = "fill";
      note(
        payload,
        localCount > 0
          ? `Found ${localCount} local companies. Searching for more.`
          : "No local tie yet. Searching nearby firms for the job.",
      );
    } else if (payload.stage === "fill") {
      const previous = payload.found;
      const remembered = await rememberedCards(args.store, payload);
      const exclude = [...previous.map((row) => row.name), ...remembered.map((card) => card.name)];
      await askFind(payload, findCompanies, "fill", exclude);
      if (payload.candidates.length > 0) {
        payload.found = [];
        await verifyCandidates(args.admin, payload, screenSites, readAge, fetchMention);
        payload.found = mergeFirms(previous, payload.found);
      } else {
        payload.found = previous;
      }
      if (payload.found.length === 0) {
        const settled = await finishWithoutNewFirms(args.store, payload);
        publicResult = settled.result;
        outcome = settled.outcome;
      } else {
        await releaseVerified();
      }
    } else if (siteStage) {
      const none = await verifyCandidates(args.admin, payload, screenSites, readAge, fetchMention);
      if (none) {
        const settled = await finishWithoutNewFirms(args.store, payload);
        publicResult = settled.result;
        outcome = settled.outcome;
      } else {
        await releaseVerified();
      }
    } else if (payload.stage === "review") {
      if (payload.found.length === 0 && payload.candidates.length > 0) {
        await verifyCandidates(args.admin, payload, screenSites, readAge, fetchMention);
      }
      if (payload.found.length === 0) {
        const settled = await finishWithoutNewFirms(args.store, payload);
        publicResult = settled.result;
        outcome = settled.outcome;
      } else {
        await review(payload, reviewCompanies);
        if (payload.found.length === 0) {
          const settled = await finishWithoutNewFirms(args.store, payload);
          publicResult = settled.result;
          outcome = settled.outcome;
        } else {
          publicResult = provisionalList(payload, await rememberedCards(args.store, payload));
          payload.stage = "store";
          outcome = "ready";
        }
      }
    } else if (payload.stage === "mentions") {
      publicResult = provisionalList(payload, await rememberedCards(args.store, payload));
      payload.stage = "store";
      outcome = "ready";
    } else if (payload.stage === "store") {
      publicResult = publishHeld(payload);
      outcome = "ready";
    } else outcome = "ready";
    if (outcome === "no_results") {
      await saveNoResults();
      return { continue: false };
    }
    if (outcome === "ready") {
      if (!publicResult || publicResult.companies.length === 0) {
        const settled = await finishWithoutNewFirms(args.store, payload);
        if (settled.outcome === "no_results") {
          await saveNoResults();
          return { continue: false };
        }
        publicResult = settled.result;
      }
      await commitSearchResult(args, payload, publicResult, payload.found.length > 0);
      return { continue: false };
    }
    payload.lock = undefined;
    payload.lockAt = undefined;
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "running",
      payload: { ...payload },
      publicResult: null,
    });
    return { continue: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Shortlist step failed";
    console.error("[hhh-gemini]", message);
    payload.lock = undefined;
    payload.lastError = message;
    note(payload, message);
    if (publicResult && publicResult.companies.length > 0) {
      payload.stage = "done";
      await savePartnerJob(args.admin, {
        id: job.id,
        status: "ready",
        payload: { ...payload },
        publicResult,
      });
      return { continue: false };
    }
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "failed",
      payload: { ...payload },
      publicResult: null,
    });
    return { continue: false };
  }
}
