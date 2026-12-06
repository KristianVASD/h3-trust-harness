import type { SupabaseClient } from "@supabase/supabase-js";
import type { HhhPublicShortlist, HhhRecommendationResult } from "@h3-trust/schema";

export type PartnerPublicResult = HhhPublicShortlist | HhhRecommendationResult;

export function isShortlistResult(
  value: PartnerPublicResult | null,
): value is HhhPublicShortlist {
  return Boolean(value && "companies" in value && Array.isArray(value.companies));
}

export type PartnerJobStatus =
  | "queued"
  | "running"
  | "ready"
  | "no_results"
  | "failed"
  | "deep_search";

export type PartnerJob = {
  id: string;
  request_id: string;
  status: PartnerJobStatus;
  payload: Record<string, unknown>;
  public_result: PartnerPublicResult | null;
};

function asJob(row: Record<string, unknown>): PartnerJob {
  const status = row.status;
  const allowed: PartnerJobStatus[] = [
    "queued",
    "running",
    "ready",
    "no_results",
    "failed",
    "deep_search",
  ];
  return {
    id: String(row.id),
    request_id: String(row.request_id),
    status: allowed.includes(status as PartnerJobStatus) ? (status as PartnerJobStatus) : "failed",
    payload: (row.payload ?? {}) as Record<string, unknown>,
    public_result: (row.public_result ?? null) as PartnerPublicResult | null,
  };
}

export async function findPartnerJobByRequest(
  admin: SupabaseClient,
  requestId: string,
): Promise<PartnerJob | null> {
  const { data, error } = await admin
    .from("partner_jobs")
    .select("id,request_id,status,payload,public_result")
    .eq("request_id", requestId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asJob(data as Record<string, unknown>) : null;
}

export async function getPartnerJob(
  admin: SupabaseClient,
  id: string,
): Promise<PartnerJob | null> {
  const { data, error } = await admin
    .from("partner_jobs")
    .select("id,request_id,status,payload,public_result")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asJob(data as Record<string, unknown>) : null;
}

export async function insertPartnerJob(
  admin: SupabaseClient,
  row: {
    id: string;
    requestId: string;
    payload: Record<string, unknown>;
    status?: PartnerJobStatus;
  },
): Promise<PartnerJob> {
  const { data, error } = await admin
    .from("partner_jobs")
    .insert({
      id: row.id,
      request_id: row.requestId,
      status: row.status ?? "queued",
      payload: row.payload,
      public_result: null,
    })
    .select("id,request_id,status,payload,public_result")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not store the shortlist job");
  return asJob(data as Record<string, unknown>);
}

export async function savePartnerJob(
  admin: SupabaseClient,
  row: {
    id: string;
    status: PartnerJobStatus;
    payload: Record<string, unknown>;
    publicResult: PartnerPublicResult | null;
  },
): Promise<void> {
  const { error } = await admin
    .from("partner_jobs")
    .update({
      status: row.status,
      payload: row.payload,
      public_result: row.publicResult,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) throw new Error(error.message);
}

export type HhhDeskJob = {
  id: string;
  requestId: string;
  status: PartnerJobStatus;
  updatedAt: string;
  place: string;
  postcode4?: string;
  gemeente?: string;
  tradeId: string;
  jobText: string;
  stage: string;
  fromCache: boolean;
  companies: Array<{
    name: string;
    website: string;
    status: string;
    score: number;
    matchNote: string;
    email?: string;
    contactUrl?: string;
  }>;
  withheld: string[];
  foundFirms: Array<{
    name: string;
    website: string;
    phone: string;
    address: string;
    email: string;
  }>;
  checkedFirms: Array<{ name: string; website: string; matchNote: string }>;
  findSkips: string[];
  findRaw?: string;
  progress: string[];
  lastError?: string;
  checked: number;
  visitCount: number;
  /** HandyHouseHelp asked for a person to search. No automatic run was started. */
  deepSearch: boolean;
  /** A resident recommendation, reviewed as goed, afkeur, or twijfel. */
  recommend: boolean;
  companyName?: string;
  website?: string;
  phone?: string;
  phoneClass?: string;
  establishment?: string;
  verdict?: "goed" | "afkeur" | "twijfel";
  review?: "open" | "goedgekeurd" | "afgekeurd";
  localPage?: string;
  notes: string[];
  hhhNotifiedAt?: string;
  hhhNotifyError?: string;
};

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function toDeskJob(row: Record<string, unknown>): HhhDeskJob {
  const job = asJob(row);
  const payload = job.payload;
  const listed = isShortlistResult(job.public_result)
    ? job.public_result.companies
    : job.public_result && "company" in job.public_result && job.public_result.company
      ? [job.public_result.company]
      : [];
  const companies = listed.map((company) => ({
    name: company.name,
    website: company.website,
    status: company.status,
    score: company.score,
    matchNote: company.matchNote,
    email: company.email,
    contactUrl: company.contactUrl,
  }));
  const withheld =
    payload.route === "recommend-check" && Array.isArray(payload.reasons)
      ? payload.reasons.filter((item): item is string => typeof item === "string")
      : Array.isArray(payload.drops)
        ? payload.drops.filter((item): item is string => typeof item === "string")
        : [];
  const firmOf = (value: unknown): { name: string; website: string; phone: string; address: string; email: string; matchNote: string } | null => {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    const name = textOf(row.name);
    if (!name) return null;
    return {
      name,
      website: textOf(row.website),
      phone: textOf(row.phone),
      address: textOf(row.address),
      email: textOf(row.email),
      matchNote: textOf(row.matchNote),
    };
  };
  const foundFirms = (Array.isArray(payload.candidates) ? payload.candidates : []).flatMap((item) => {
    const firm = firmOf(item);
    return firm
      ? [{ name: firm.name, website: firm.website, phone: firm.phone, address: firm.address, email: firm.email }]
      : [];
  });
  const checkedFirms = (Array.isArray(payload.found) ? payload.found : []).flatMap((item) => {
    const firm = firmOf(item);
    return firm ? [{ name: firm.name, website: firm.website, matchNote: firm.matchNote }] : [];
  });
  return {
    id: job.id,
    requestId: job.request_id,
    status: job.status,
    updatedAt: textOf(row.updated_at),
    place: textOf(payload.placeLabel),
    postcode4: textOf(payload.postcode4) || undefined,
    gemeente: textOf(payload.gemeente) || undefined,
    tradeId: textOf(payload.tradeId),
    jobText: textOf(payload.jobText),
    stage: textOf(payload.stage),
    fromCache: payload.fromCache === true,
    companies,
    withheld,
    foundFirms,
    checkedFirms,
    findSkips: Array.isArray(payload.findSkips)
      ? payload.findSkips.filter((item): item is string => typeof item === "string")
      : [],
    findRaw: textOf(payload.findRaw) || undefined,
    progress: Array.isArray(payload.progress)
      ? payload.progress.filter((item): item is string => typeof item === "string")
      : [],
    lastError: textOf(payload.lastError) || undefined,
    checked: typeof payload.assessIndex === "number" ? payload.assessIndex : 0,
    visitCount: Array.isArray(payload.shortlist) ? payload.shortlist.length : 0,
    deepSearch: payload.deepSearch === true || payload.route === "deep-search",
    recommend: payload.route === "recommend-check",
    companyName: textOf(payload.name) || undefined,
    website: textOf(payload.website) || undefined,
    phone: textOf(payload.phone) || undefined,
    phoneClass: textOf(payload.phoneClass) || undefined,
    establishment: textOf(payload.establishment) || undefined,
    verdict:
      payload.verdict === "goed" || payload.verdict === "afkeur" || payload.verdict === "twijfel"
        ? payload.verdict
        : undefined,
    review:
      payload.review === "open" ||
      payload.review === "goedgekeurd" ||
      payload.review === "afgekeurd"
        ? payload.review
        : undefined,
    localPage: textOf(
      payload.localMention && typeof payload.localMention === "object"
        ? (payload.localMention as { sourceName?: unknown }).sourceName
        : "",
    ) || undefined,
    notes: Array.isArray(payload.notes)
      ? payload.notes.filter((item): item is string => typeof item === "string")
      : [],
    hhhNotifiedAt: textOf(payload.hhhNotifiedAt) || undefined,
    hhhNotifyError: textOf(payload.hhhNotifyError) || undefined,
  };
}

export async function listPartnerJobs(
  admin: SupabaseClient,
  limit = 40,
): Promise<HhhDeskJob[]> {
  const { data, error } = await admin
    .from("partner_jobs")
    .select("id,request_id,status,payload,public_result,updated_at")
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => toDeskJob(row as Record<string, unknown>));
}

/** Mark every queued/running job failed so kick chains stop. */
export async function abortLivePartnerJobs(
  admin: SupabaseClient,
  reason = "Aborted from Mission Control",
): Promise<number> {
  const { data, error } = await admin
    .from("partner_jobs")
    .select("id,payload")
    .in("status", ["queued", "running"]);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  let aborted = 0;
  for (const row of rows) {
    const payload = {
      ...((row.payload ?? {}) as Record<string, unknown>),
      lastError: reason,
      lock: null,
      lockAt: null,
    };
    const { error: updateError } = await admin
      .from("partner_jobs")
      .update({
        status: "failed",
        payload,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    if (!updateError) aborted += 1;
  }
  return aborted;
}

/** Delete the newest partner_jobs rows (desk cleanup). */
export async function deleteRecentPartnerJobs(
  admin: SupabaseClient,
  limit = 40,
): Promise<number> {
  const capped = Math.min(Math.max(limit, 1), 200);
  const { data, error } = await admin
    .from("partner_jobs")
    .select("id")
    .order("updated_at", { ascending: false })
    .limit(capped);
  if (error) throw new Error(error.message);
  const ids = (data ?? []).map((row) => String(row.id));
  if (ids.length === 0) return 0;
  const { error: deleteError } = await admin
    .from("partner_jobs")
    .delete()
    .in("id", ids);
  if (deleteError) throw new Error(deleteError.message);
  return ids.length;
}
