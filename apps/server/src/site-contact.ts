import {
  chooseSiteEmail,
  companyNameOnPage,
  emailOnOwnHost,
  emailsInPage,
  foldTradeLabel,
  looksLikeContactUrl,
  publicHttpUrl,
  sameHostContactUrl,
  websiteHost,
  type GeminiCandidate,
  type GeminiEvidenceResult,
} from "@h3-trust/schema";
import { fetchPage, pageBlocked, type FetchedPage } from "./address-search-fetch.js";

type PageFetch = (url: string, timeoutMs?: number) => Promise<FetchedPage>;

const PAGE_TIMEOUT_MS = 8000;
const MAX_PAGES = 3;
const CONCURRENCY = 4;
const LEAD_HOST = /(?:^|\.)(?:werkspot|trustoo|zoofy|vergelijk)\.nl$/i;

function namesMatch(left: string, right: string): boolean {
  const a = foldTradeLabel(left);
  const b = foldTradeLabel(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 8 && b.length >= 8 && (a.includes(b) || b.includes(a));
}

function citedOwnPages(candidate: GeminiCandidate, evidence: GeminiEvidenceResult): string[] {
  const host = websiteHost(candidate.website);
  if (!host) return [];
  const urls = evidence.companies
    .filter((company) => namesMatch(company.name, candidate.name))
    .flatMap((company) => company.claims.map((claim) => claim.source_url));
  const own = [...new Set(urls.filter((url) => websiteHost(url) === host))];
  own.sort((left, right) => Number(looksLikeContactUrl(right)) - Number(looksLikeContactUrl(left)));
  return own;
}

async function readCandidate(
  candidate: GeminiCandidate,
  evidence: GeminiEvidenceResult,
  fetchImpl: PageFetch,
): Promise<GeminiCandidate> {
  const ownHost = websiteHost(candidate.website);
  const home = publicHttpUrl(candidate.website);
  if (!ownHost || !home) return candidate;
  if (candidate.email.trim() && emailOnOwnHost(candidate.email, ownHost)) return candidate;

  const planned: string[] = [];
  const push = (url: string | undefined) => {
    const absolute = publicHttpUrl(url);
    if (!absolute || websiteHost(absolute) !== ownHost || planned.includes(absolute)) return;
    planned.push(absolute);
  };
  for (const url of citedOwnPages(candidate, evidence)) push(url);
  push(home);

  const found: string[] = [];
  let contactUrl: string | undefined;
  let attempts = 0;
  for (let index = 0; index < planned.length && attempts < MAX_PAGES; index += 1) {
    const url = planned[index]!;
    attempts += 1;
    const page = await fetchImpl(url, PAGE_TIMEOUT_MS).catch(() => null);
    if (!page || !page.ok || pageBlocked(url, page.status, page.html, page.text)) continue;
    const opened = publicHttpUrl(page.url) ?? url;
    if (looksLikeContactUrl(opened)) contactUrl = opened;
    found.push(...emailsInPage(page.html));
    const link = sameHostContactUrl(page.html, opened);
    if (link) {
      contactUrl ??= link;
      push(link);
    }
    const own = found.some((email) => emailOnOwnHost(email, ownHost));
    if (own) break;
  }

  const email = chooseSiteEmail({ found, ownHost, current: candidate.email });
  if (email) return { ...candidate, email, contactUrl: undefined };
  return {
    ...candidate,
    email: "",
    contactUrl: contactUrl ?? home,
  };
}

async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await run(items[index]!);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Read each company site and copy a public email, or the contact page when the site shows none. */
export async function fillCandidateContacts(
  candidates: readonly GeminiCandidate[],
  evidence: GeminiEvidenceResult,
  fetchImpl: PageFetch = fetchPage,
): Promise<{ candidates: GeminiCandidate[]; filled: number; contactOnly: number }> {
  if (candidates.length === 0) return { candidates: [], filled: 0, contactOnly: 0 };
  const next = await mapPool(candidates, CONCURRENCY, (candidate) =>
    readCandidate(candidate, evidence, fetchImpl),
  );
  let filled = 0;
  let contactOnly = 0;
  for (let index = 0; index < candidates.length; index += 1) {
    const before = candidates[index]!.email.trim().toLowerCase();
    const after = next[index]!.email.trim().toLowerCase();
    if (after && after !== before) filled += 1;
    else if (!after && next[index]!.contactUrl) contactOnly += 1;
  }
  return { candidates: next, filled, contactOnly };
}

/** A job word on the homepage. The snippet is the surrounding text, at most 200 characters. */
export function matchServiceKeywords(
  text: string,
  keywords: readonly string[],
): { matched: boolean; snippet: string | null; keywordsChecked: string[] } {
  const checked = keywords.map((word) => word.trim()).filter(Boolean).slice(0, 12);
  const hay = foldTradeLabel(text);
  for (const word of checked) {
    const needle = foldTradeLabel(word);
    if (!needle || !hay.includes(needle)) continue;
    const at = text.toLowerCase().indexOf(word.toLowerCase());
    const start = at >= 0 ? Math.max(0, at - 60) : 0;
    const snippet = text
      .slice(start, start + 200)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    return { matched: true, snippet: snippet || null, keywordsChecked: checked };
  }
  return { matched: false, snippet: null, keywordsChecked: checked };
}

/** KvK followed by eight digits on the company page. */
export function readKvkNumber(text: string): string | undefined {
  const match = text.match(/\bkvk\b[^0-9]{0,16}(\d{8})\b/i);
  return match?.[1];
}

function ldNodes(value: unknown, out: Record<string, unknown>[]): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) ldNodes(item, out);
    return;
  }
  const row = value as Record<string, unknown>;
  out.push(row);
  if (Array.isArray(row["@graph"])) ldNodes(row["@graph"], out);
}

/** JSON-LD LocalBusiness address and phone, used only to fill an empty field. */
export function readLocalBusiness(html: string): { address?: string; phone?: string } {
  const found: { address?: string; phone?: string } = {};
  const blocks = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const block of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(block[1] ?? "");
    } catch {
      continue;
    }
    const nodes: Record<string, unknown>[] = [];
    ldNodes(data, nodes);
    for (const node of nodes) {
      const type = node["@type"];
      const types = (Array.isArray(type) ? type : [type]).filter(
        (item): item is string => typeof item === "string",
      );
      if (!types.some((item) => /localbusiness|organization/i.test(item))) continue;
      if (!found.phone && typeof node.telephone === "string" && node.telephone.trim()) {
        found.phone = node.telephone.trim();
      }
      const address = node.address;
      if (!found.address && address && typeof address === "object") {
        const row = address as Record<string, unknown>;
        const street = typeof row.streetAddress === "string" ? row.streetAddress.trim() : "";
        const postal = typeof row.postalCode === "string" ? row.postalCode.trim() : "";
        const city = typeof row.addressLocality === "string" ? row.addressLocality.trim() : "";
        const joined = [street, postal, city].filter(Boolean).join(", ");
        if (joined) found.address = joined;
      }
    }
  }
  return found;
}

function pageNotes(
  candidate: GeminiCandidate,
  page: FetchedPage,
  keywords: readonly string[],
): GeminiCandidate {
  let next = candidate;
  if (keywords.length > 0) {
    next = { ...next, serviceMatch: matchServiceKeywords(page.text, keywords) };
  }
  const kvkNumber = readKvkNumber(`${page.text}\n${page.html}`);
  if (kvkNumber) next = { ...next, kvkNumber };
  const business = readLocalBusiness(page.html);
  if (business.address && !next.address.trim()) next = { ...next, address: business.address };
  if (business.phone && !next.phone.trim()) next = { ...next, phone: business.phone };
  return next;
}

/** One homepage read per firm. A missing site stays, with an empty website. A page without the name does not. */
export async function screenCandidateSites(
  candidates: readonly GeminiCandidate[],
  evidence: GeminiEvidenceResult,
  fetchImpl: PageFetch = fetchPage,
  options?: { keywords?: readonly string[] },
): Promise<{
  candidates: GeminiCandidate[];
  drops: string[];
  filled: number;
  contactOnly: number;
}> {
  const keywords = options?.keywords ?? [];
  const judged = await mapPool(candidates, CONCURRENCY, async (candidate) => {
    const host = websiteHost(candidate.website);
    const home = publicHttpUrl(candidate.website);
    if (host && LEAD_HOST.test(host)) {
      return { drop: `${candidate.name}: lead site` as string | undefined, home, page: null as FetchedPage | null, candidate };
    }
    if (!host || !home) {
      return { drop: undefined, home, page: null, candidate: { ...candidate, website: "" } };
    }
    const page = await fetchImpl(home, PAGE_TIMEOUT_MS).catch(() => null);
    if (!page || !page.ok || pageBlocked(home, page.status, page.html, page.text)) {
      return { drop: undefined, home, page: null, candidate: { ...candidate, website: "" } };
    }
    if (!companyNameOnPage(candidate.name, page.text)) {
      return { drop: `${candidate.name}: name not on the company site`, home, page: null, candidate };
    }
    return { drop: undefined, home, page, candidate: pageNotes(candidate, page, keywords) };
  });
  const kept: GeminiCandidate[] = [];
  const drops: string[] = [];
  const cache = new Map<string, FetchedPage>();
  for (const row of judged) {
    if (row.drop) {
      drops.push(row.drop);
      continue;
    }
    kept.push(row.candidate);
    if (row.home && row.page) cache.set(row.home, row.page);
  }
  const contact = await fillCandidateContacts(kept, evidence, async (url, timeoutMs) => {
    const key = publicHttpUrl(url);
    const cached = key ? cache.get(key) : undefined;
    if (cached) return cached;
    return fetchImpl(url, timeoutMs);
  });
  return {
    candidates: contact.candidates,
    drops,
    filled: contact.filled,
    contactOnly: contact.contactOnly,
  };
}
