import {
  acceptLocalPage,
  rosterUrlKey,
  websiteHost,
  type GeminiCandidate,
  type LocalHit,
} from "@h3-trust/schema";
import { pageBlocked } from "./address-search-fetch.js";

export type PointerPage = {
  url: string;
  ok: boolean;
  status: number;
  html: string;
  text: string;
};

type PointerTarget = {
  url: string;
  kind: "local_org" | "branche";
  organization: string;
  role: string;
};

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

function targets(candidate: GeminiCandidate): PointerTarget[] {
  const out: PointerTarget[] = [];
  if (candidate.localMention?.sourceUrl) {
    out.push({
      url: candidate.localMention.sourceUrl,
      kind: "local_org",
      organization: candidate.localMention.organization,
      role: candidate.localMention.role || "lid",
    });
  }
  if (candidate.brancheMembership?.sourceUrl) {
    out.push({
      url: candidate.brancheMembership.sourceUrl,
      kind: "branche",
      organization: candidate.brancheMembership.organization,
      role: "lid",
    });
  }
  return out;
}

async function confirmOne(
  candidate: GeminiCandidate,
  optOutKeys: ReadonlySet<string>,
  fetchPage: (url: string) => Promise<PointerPage>,
): Promise<GeminiCandidate> {
  const hits: LocalHit[] = [];
  for (const pointer of targets(candidate)) {
    const key = rosterUrlKey(pointer.url);
    if (!key || optOutKeys.has(key)) continue;
    let page: PointerPage;
    try {
      page = await fetchPage(pointer.url);
    } catch {
      continue;
    }
    const url = page.url || pointer.url;
    if (!page.ok || pageBlocked(url, page.status, page.html, page.text)) continue;
    if (
      !acceptLocalPage({
        companyName: candidate.name,
        ownHost: websiteHost(candidate.website) ?? "",
        url,
        text: page.text,
      })
    ) {
      continue;
    }
    hits.push({
      kind: pointer.kind,
      sourceName: pointer.organization,
      url: pointer.url,
      relation: pointer.role,
      host: websiteHost(pointer.url) ?? "",
      extra: { organization: pointer.organization, role: pointer.role },
    });
  }
  if (hits.length === 0) return candidate;
  return { ...candidate, pointerVerified: true, verifiedHits: hits };
}

/** Fetch pointer pages that are not opted out. A miss leaves the candidate without that fact. */
export async function confirmPointers(
  candidates: readonly GeminiCandidate[],
  optOutKeys: ReadonlySet<string>,
  fetchPage: (url: string) => Promise<PointerPage>,
): Promise<GeminiCandidate[]> {
  if (candidates.length === 0) return [];
  return mapPool(candidates, 4, (candidate) => confirmOne(candidate, optOutKeys, fetchPage));
}
