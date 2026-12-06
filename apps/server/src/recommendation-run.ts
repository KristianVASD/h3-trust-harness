import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  RECOMMENDATION_MIN_DOMAIN_YEARS,
  acceptLocalPage,
  companiesWithLocalMention,
  companyNameOnPage,
  companySiteFromWebsite,
  decideRecommendReview,
  domainAgeYears,
  establishmentClue,
  pageHasStreet,
  placeInSiteIdentity,
  recommendApprovedBody,
  recommendPhoneClass,
  registrationMillis,
  tradeIdentityNames,
  tradeLabel,
  type EstablishmentClue,
  type RecommendPhoneClass,
  type RecommendReviewSignals,
  type RecommendVerdict,
  type TradeId,
} from "@h3-trust/schema";
import type { Store } from "@h3-trust/store";
import { fetchPage, pageBlocked } from "./address-search-fetch.js";
import { assessCompany } from "./company-assess.js";
import { checkLocalMentions } from "./hhh-gemini-search.js";
import { postRecommendApproved } from "./hhh-recommend-callback.js";
import { getPartnerJob, savePartnerJob, toDeskJob, type HhhDeskJob } from "./hhh-shortlist-jobs.js";
import { storeRecommendation } from "./hhh-shortlist-persist.js";
import type { PlaceCellStore } from "./place-cell-store.js";

const STALE_MS = 90_000;

type RecommendStage = "resolve" | "site" | "gates" | "mention" | "store" | "done";

type LocalMention = {
  kind: "ov" | "sport" | "festivity";
  url: string;
  sourceName: string;
};

type RecommendReviewState = "open" | "goedgekeurd" | "afgekeurd";

type RecommendPayload = {
  route: "recommend-check";
  requestId: string;
  postcode4?: string;
  gemeente?: string;
  woonplaats?: string;
  placeLabel: string;
  lat: number;
  lon: number;
  tradeId: TradeId;
  name: string;
  phone: string;
  email: string;
  recommenderRef?: string;
  residentReason?: string;
  stage: RecommendStage;
  lock?: string;
  lockAt?: string;
  website: string;
  host: string;
  pageTitle: string;
  pageText: string;
  foundEmails: string[];
  phones: string[];
  listedPhone: string;
  siteLoaded: boolean;
  nameOnPage: boolean;
  tradeMatch: boolean;
  fakeLocal: boolean;
  leadHost: boolean;
  platformHost: boolean;
  phoneClass: RecommendPhoneClass;
  establishment: EstablishmentClue;
  streetAddress: boolean;
  domainAgeYears: number | null;
  placeInIdentity: boolean;
  earlyReason?: string;
  localMention: LocalMention | null;
  verdict?: RecommendVerdict;
  review: RecommendReviewState;
  companyId?: string;
  hhhNotifiedAt?: string;
  hhhNotifyError?: string;
  reasons: string[];
  notes: string[];
  progress: string[];
  lastError?: string;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function pageTitle(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return (match?.[1] ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function readRecommendPayload(raw: Record<string, unknown>): RecommendPayload | null {
  if (raw.route !== "recommend-check") return null;
  const tradeId = asString(raw.tradeId);
  const name = asString(raw.name);
  if (!tradeId || !name) return null;
  const email = asString(raw.email) ?? "";
  const stages: RecommendStage[] = ["resolve", "site", "gates", "mention", "store", "done"];
  const stage = stages.includes(raw.stage as RecommendStage)
    ? (raw.stage as RecommendStage)
    : "resolve";
  const local = raw.localMention;
  let localMention: LocalMention | null = null;
  if (local && typeof local === "object") {
    const row = local as Record<string, unknown>;
    const kind = row.kind;
    const url = asString(row.url);
    const sourceName = asString(row.sourceName);
    if (
      url &&
      sourceName &&
      (kind === "ov" || kind === "sport" || kind === "festivity")
    ) {
      localMention = { kind, url, sourceName };
    }
  }
  const phoneClasses: RecommendPhoneClass[] = [
    "geographic",
    "mobile",
    "national",
    "mixed",
    "none",
  ];
  const establishments: EstablishmentClue[] = [
    "office_rental",
    "business_unit",
    "uncertain",
    "none",
  ];
  const verdicts: RecommendVerdict[] = ["goed", "afkeur", "twijfel"];
  const reviews: RecommendReviewState[] = ["open", "goedgekeurd", "afgekeurd"];
  return {
    route: "recommend-check",
    requestId: asString(raw.requestId) ?? "",
    postcode4: asString(raw.postcode4),
    gemeente: asString(raw.gemeente),
    woonplaats: asString(raw.woonplaats),
    placeLabel: asString(raw.placeLabel) ?? "NL",
    lat: typeof raw.lat === "number" ? raw.lat : 0,
    lon: typeof raw.lon === "number" ? raw.lon : 0,
    tradeId: tradeId as TradeId,
    name,
    phone: asString(raw.phone) ?? "",
    email,
    recommenderRef: asString(raw.recommenderRef),
    residentReason: asString(raw.residentReason),
    stage,
    lock: asString(raw.lock),
    lockAt: asString(raw.lockAt),
    website: asString(raw.website) ?? "",
    host: asString(raw.host) ?? "",
    pageTitle: asString(raw.pageTitle) ?? "",
    pageText: asString(raw.pageText)?.slice(0, 8000) ?? "",
    foundEmails: asStringList(raw.foundEmails).slice(0, 12),
    phones: asStringList(raw.phones).slice(0, 8),
    listedPhone: asString(raw.listedPhone) ?? "",
    siteLoaded: raw.siteLoaded === true,
    nameOnPage: raw.nameOnPage === true,
    tradeMatch: raw.tradeMatch === true,
    fakeLocal: raw.fakeLocal === true,
    leadHost: raw.leadHost === true,
    platformHost: raw.platformHost === true,
    phoneClass: phoneClasses.includes(raw.phoneClass as RecommendPhoneClass)
      ? (raw.phoneClass as RecommendPhoneClass)
      : "none",
    establishment: establishments.includes(raw.establishment as EstablishmentClue)
      ? (raw.establishment as EstablishmentClue)
      : "none",
    streetAddress: raw.streetAddress === true,
    domainAgeYears: typeof raw.domainAgeYears === "number" ? raw.domainAgeYears : null,
    placeInIdentity: raw.placeInIdentity === true,
    earlyReason: asString(raw.earlyReason),
    localMention,
    verdict: verdicts.includes(raw.verdict as RecommendVerdict)
      ? (raw.verdict as RecommendVerdict)
      : undefined,
    review: reviews.includes(raw.review as RecommendReviewState)
      ? (raw.review as RecommendReviewState)
      : "open",
    companyId: asString(raw.companyId),
    hhhNotifiedAt: asString(raw.hhhNotifiedAt),
    hhhNotifyError: asString(raw.hhhNotifyError),
    reasons: asStringList(raw.reasons).slice(0, 12),
    notes: asStringList(raw.notes).slice(0, 12),
    progress: asStringList(raw.progress).slice(-30),
    lastError: asString(raw.lastError),
  };
}

function note(payload: RecommendPayload, message: string): void {
  payload.progress = [...payload.progress, message].slice(-30);
}

function canRun(payload: RecommendPayload, incoming?: string): boolean {
  const at = payload.lockAt ? Date.parse(payload.lockAt) : Number.NaN;
  const fresh = Boolean(payload.lock) && Number.isFinite(at) && Date.now() - at < STALE_MS;
  if (!fresh) return true;
  return Boolean(incoming) && incoming === payload.lock;
}

function modelName(): string {
  return process.env.OPENROUTER_MODEL?.trim() || "minimax/minimax-m3:free";
}

function placeName(payload: RecommendPayload): string {
  return payload.woonplaats || payload.placeLabel || payload.gemeente || "NL";
}

async function readDomainRegistration(host: string): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(host)}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/rdap+json, application/json" },
    });
    if (!res.ok) return null;
    return registrationMillis(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function signalsOf(payload: RecommendPayload, localMention: boolean): RecommendReviewSignals {
  return {
    siteLoaded: payload.siteLoaded,
    nameOnPage: payload.nameOnPage,
    nameOnLocalPage: localMention,
    tradeMatch: payload.tradeMatch,
    fakeLocal: payload.fakeLocal,
    leadHost: payload.leadHost,
    phoneClass: payload.phoneClass,
    establishment: payload.establishment,
    localMention,
  };
}

function refreshClues(payload: RecommendPayload): void {
  payload.phoneClass = recommendPhoneClass([payload.phone, payload.pageText, ...payload.phones]);
  payload.establishment = establishmentClue(`${payload.pageTitle}\n${payload.pageText}`);
  payload.streetAddress = pageHasStreet(payload.pageText);
}

function extraNotes(payload: RecommendPayload): string[] {
  const notes: string[] = [];
  if (payload.platformHost) notes.push("platform_host");
  if (payload.placeInIdentity) notes.push("place_in_identity");
  if (
    payload.domainAgeYears != null &&
    payload.domainAgeYears < RECOMMENDATION_MIN_DOMAIN_YEARS
  ) {
    notes.push("domain_young");
  } else if (payload.siteLoaded && payload.host && payload.domainAgeYears == null) {
    notes.push("domain_age_unknown");
  }
  return notes;
}

async function resolveSite(payload: RecommendPayload): Promise<void> {
  const site = companySiteFromWebsite(payload.website);
  if (!site.ok && site.reason === "lead_host") {
    payload.leadHost = true;
    payload.earlyReason = site.reason;
    payload.stage = "store";
    note(payload, "Lead site.");
    return;
  }
  if (!site.ok) {
    payload.earlyReason = site.reason;
    payload.stage = "store";
    note(payload, `No company site: ${site.reason}.`);
    return;
  }
  payload.host = site.host;
  payload.website = site.website;
  payload.platformHost = site.platform;
  payload.stage = "site";
  note(payload, `Checking ${site.host}.`);
}

async function readSite(payload: RecommendPayload): Promise<void> {
  const page = await fetchPage(payload.website);
  const usable =
    page.ok &&
    !pageBlocked(page.url || payload.website, page.status, page.html, page.text) &&
    page.text.trim().length >= 40;
  if (usable) {
    payload.pageTitle = pageTitle(page.html);
    payload.pageText = page.text.replace(/\s+/g, " ").trim().slice(0, 8000);
    payload.nameOnPage = companyNameOnPage(payload.name, page.text);
  }
  const assessment = await assessCompany({
    name: payload.name,
    website: payload.website,
    tradeId: payload.tradeId,
    elementCodes: [],
    jobText: "",
    woonplaats: payload.woonplaats || payload.placeLabel,
    postcode4: payload.postcode4,
    signal: "not_listed",
    model: modelName(),
  });
  if (assessment.withholdReason === "site_unreachable") {
    payload.siteLoaded = false;
    payload.tradeMatch = true;
    payload.fakeLocal = false;
  } else {
    payload.siteLoaded = true;
    payload.fakeLocal = assessment.verdict === "fake_local";
    payload.tradeMatch = assessment.withholdReason !== "trade_mismatch";
    if (!payload.nameOnPage && usable) {
      payload.nameOnPage = companyNameOnPage(payload.name, assessment.profileSnippet);
    }
  }
  payload.stage = "gates";
  note(payload, payload.siteLoaded ? "Site read." : "Site could not be read.");
}

async function applyGates(payload: RecommendPayload): Promise<void> {
  refreshClues(payload);
  if (payload.siteLoaded && payload.host) {
    const registered = await readDomainRegistration(payload.host);
    payload.domainAgeYears = registered == null ? null : domainAgeYears(registered);
    payload.placeInIdentity = placeInSiteIdentity({
      host: payload.host,
      title: payload.pageTitle,
      place: placeName(payload),
      tradeNames: tradeIdentityNames(payload.tradeId),
    });
  }
  const preview = decideRecommendReview(signalsOf(payload, false));
  payload.reasons = preview.reasons;
  payload.verdict = preview.verdict;
  payload.stage = preview.verdict === "afkeur" ? "store" : "mention";
  note(
    payload,
    preview.verdict === "afkeur"
      ? `Afkeur: ${preview.reasons.join(", ")}.`
      : "Geen hard fraude-signaal. Lokale pagina volgt.",
  );
}

async function readMention(payload: RecommendPayload): Promise<void> {
  try {
    const check = await checkLocalMentions({
      place: placeName(payload),
      tradeLabel: tradeLabel(payload.tradeId),
      companies: [
        {
          name: payload.name,
          website: payload.website,
          address: "",
          phone: payload.phone,
          email: payload.email,
        },
      ],
    });
    const found = companiesWithLocalMention(
      [
        {
          name: payload.name,
          website: payload.website,
          address: "",
          phone: payload.phone,
          email: payload.email,
        },
      ],
      check,
    );
    for (const hit of (found[0]?.hits ?? []).slice(0, 4)) {
      if (hit.kind !== "ov" && hit.kind !== "sport" && hit.kind !== "festivity") continue;
      const page = await fetchPage(hit.url);
      if (!page.ok || pageBlocked(page.url || hit.url, page.status, page.html, page.text)) {
        continue;
      }
      const landed = page.url || hit.url;
      if (
        acceptLocalPage({
          companyName: payload.name,
          ownHost: payload.host,
          url: hit.url,
          text: page.text,
        }) &&
        acceptLocalPage({
          companyName: payload.name,
          ownHost: payload.host,
          url: landed,
          text: page.text,
        })
      ) {
        payload.localMention = { kind: hit.kind, url: hit.url, sourceName: hit.sourceName };
        break;
      }
    }
  } catch (err) {
    note(
      payload,
      err instanceof Error ? err.message : "Local mention check did not return a page.",
    );
  }
  payload.stage = "store";
  note(
    payload,
    payload.localMention
      ? `Local page: ${payload.localMention.sourceName}.`
      : "Geen lokale pagina.",
  );
}

async function deliverRecommendApproval(args: {
  store: Store;
  cells: PlaceCellStore;
  jobId: string;
  payload: RecommendPayload;
}): Promise<void> {
  const payload = args.payload;
  if (!payload.website) {
    payload.review = "goedgekeurd";
    payload.hhhNotifyError = "Geen website om door te sturen";
    return;
  }
  const place = placeName(payload);
  if (!payload.companyId) {
    const stored = await storeRecommendation({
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
      row: {
        name: payload.name,
        website: payload.website,
        phone: payload.phone,
        email: payload.email,
        publish: true,
        matchNote: payload.localMention
          ? `Vermeld bij ${payload.localMention.sourceName}.`
          : `Aanbevolen door een klant uit ${place}.`,
        local: payload.localMention,
        queueInvite: false,
      },
      observedAt: new Date().toISOString(),
    });
    payload.companyId = stored.id ?? undefined;
  }
  payload.review = "goedgekeurd";
  payload.verdict = "goed";
  if (!payload.companyId) {
    payload.hhhNotifyError = "Could not store the company";
    return;
  }
  if (payload.hhhNotifiedAt) return;
  const body = recommendApprovedBody({
    requestId: payload.requestId,
    jobId: args.jobId,
    id: payload.companyId,
    name: payload.name,
    phone: payload.phone || null,
    email: payload.email || null,
    website: payload.website,
    tradeId: payload.tradeId,
    place: place === "NL" ? null : place,
    vestigingChecked:
      payload.siteLoaded &&
      payload.establishment !== "office_rental" &&
      payload.establishment !== "uncertain",
    streetAddress: payload.streetAddress,
  });
  const sent = await postRecommendApproved(body);
  if (sent.ok) {
    payload.hhhNotifiedAt = new Date().toISOString();
    payload.hhhNotifyError = undefined;
    return;
  }
  payload.hhhNotifyError = sent.error;
}

async function finish(args: {
  store: Store;
  cells: PlaceCellStore;
  jobId: string;
  payload: RecommendPayload;
}): Promise<void> {
  const payload = args.payload;
  refreshClues(payload);
  let decision = decideRecommendReview(signalsOf(payload, Boolean(payload.localMention)));
  if (payload.earlyReason === "invalid_website" && decision.verdict !== "afkeur") {
    decision = {
      verdict: "twijfel",
      reasons: [
        "invalid_website",
        ...decision.reasons.filter((reason) => reason !== "site_unreachable"),
      ],
      notes: decision.notes,
    };
  }
  payload.verdict = decision.verdict;
  payload.reasons = decision.reasons;
  payload.notes = [...decision.notes, ...extraNotes(payload)].slice(0, 12);
  payload.review = "open";
  if (decision.verdict === "goed") {
    await deliverRecommendApproval(args);
  }
  payload.stage = "done";
  note(
    payload,
    payload.verdict === "goed"
      ? payload.hhhNotifiedAt
        ? "Goedgekeurd en doorgestuurd."
        : "Goedgekeurd. Nog niet afgeleverd."
      : `Oordeel: ${payload.verdict}.`,
  );
}

export async function runRecommendationSlice(args: {
  admin: SupabaseClient;
  store: Store;
  cells: PlaceCellStore;
  jobId: string;
  lock?: string;
  release?: boolean;
}): Promise<{ continue: boolean; lock?: string }> {
  const job = await getPartnerJob(args.admin, args.jobId);
  if (!job || job.status === "ready" || job.status === "failed") return { continue: false };
  const payload = readRecommendPayload(job.payload);
  if (!payload) return { continue: false };
  if (!canRun(payload, args.lock)) return { continue: false };
  const lock = randomUUID();
  payload.lock = lock;
  payload.lockAt = new Date().toISOString();
  await savePartnerJob(args.admin, {
    id: job.id,
    status: "running",
    payload: { ...payload },
    publicResult: null,
  });
  try {
    if (payload.stage === "resolve") await resolveSite(payload);
    else if (payload.stage === "site") await readSite(payload);
    else if (payload.stage === "gates") await applyGates(payload);
    else if (payload.stage === "mention") await readMention(payload);
    else if (payload.stage === "store") {
      await finish({ store: args.store, cells: args.cells, jobId: job.id, payload });
    } else payload.stage = "done";
    const done = payload.stage === "done";
    if (done) {
      payload.lock = undefined;
      payload.lockAt = undefined;
      await savePartnerJob(args.admin, {
        id: job.id,
        status: "ready",
        payload: { ...payload },
        publicResult: null,
      });
      return { continue: false };
    }
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "running",
      payload: { ...payload },
      publicResult: null,
    });
    if (args.release) {
      payload.lock = undefined;
      payload.lockAt = undefined;
      await savePartnerJob(args.admin, {
        id: job.id,
        status: "running",
        payload: { ...payload },
        publicResult: null,
      });
    }
    return { continue: true, lock: args.release ? undefined : lock };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Recommendation step failed";
    console.error("[hhh-recommend]", message);
    payload.lock = undefined;
    payload.lastError = message;
    note(payload, message);
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "failed",
      payload: { ...payload },
      publicResult: null,
    });
    return { continue: false };
  }
}

function deskOf(id: string, requestId: string, status: string, payload: RecommendPayload): HhhDeskJob {
  return toDeskJob({
    id,
    request_id: requestId,
    status,
    payload: { ...payload },
    public_result: null,
    updated_at: new Date().toISOString(),
  });
}

export async function approveRecommendJob(args: {
  admin: SupabaseClient;
  store: Store;
  cells: PlaceCellStore;
  jobId: string;
}): Promise<HhhDeskJob> {
  const job = await getPartnerJob(args.admin, args.jobId);
  const payload = job ? readRecommendPayload(job.payload) : null;
  if (!job || !payload) throw new Error("Recommendation job not found");
  if (job.status !== "ready" || payload.stage !== "done") {
    throw new Error("De controle is nog niet klaar");
  }
  if (!payload.hhhNotifiedAt) {
    if (payload.verdict !== "goed" && !payload.notes.includes("handmatig_goedgekeurd")) {
      payload.notes = [...payload.notes, "handmatig_goedgekeurd"].slice(0, 12);
    }
    await deliverRecommendApproval({
      store: args.store,
      cells: args.cells,
      jobId: job.id,
      payload,
    });
    await savePartnerJob(args.admin, {
      id: job.id,
      status: "ready",
      payload: { ...payload },
      publicResult: null,
    });
  }
  return deskOf(job.id, job.request_id, "ready", payload);
}

export async function rejectRecommendJob(args: {
  admin: SupabaseClient;
  jobId: string;
}): Promise<HhhDeskJob> {
  const job = await getPartnerJob(args.admin, args.jobId);
  const payload = job ? readRecommendPayload(job.payload) : null;
  if (!job || !payload) throw new Error("Recommendation job not found");
  if (job.status !== "ready" || payload.stage !== "done") {
    throw new Error("De controle is nog niet klaar");
  }
  if (payload.hhhNotifiedAt) throw new Error("Al doorgestuurd naar HHH");
  payload.review = "afgekeurd";
  await savePartnerJob(args.admin, {
    id: job.id,
    status: "ready",
    payload: { ...payload },
    publicResult: null,
  });
  return deskOf(job.id, job.request_id, "ready", payload);
}
