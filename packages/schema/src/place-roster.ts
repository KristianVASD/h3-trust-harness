import { z } from "zod";

const RosterKindSchema = z.enum(["ov", "sport", "festivity", "branche"]);

export const PlaceRosterSchema = z.object({
  postcode4: z.string().regex(/^\d{4}$/),
  gemeente: z.string().optional(),
  placeLabel: z.string().optional(),
  builtAt: z.string().min(1),
  expiresAt: z.string().min(1),
  organizations: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        url: z.string().min(1),
        kind: RosterKindSchema,
        optOut: z.boolean().default(false),
        lastRead: z.string().optional(),
        members: z.array(z.object({ name: z.string(), observedAt: z.string() })).default([]),
        sponsors: z.array(z.object({ name: z.string(), observedAt: z.string() })).default([]),
      }),
    )
    .default([]),
  sourceRegister: z
    .array(
      z.object({
        url: z.string().min(1),
        kind: RosterKindSchema,
        optOut: z.boolean().default(false),
        tosChecked: z.boolean().default(false),
        lastRead: z.string().optional(),
        reason: z.string().optional(),
      }),
    )
    .default([]),
  /** One local-sponsor search per trade. A hit and a miss both stay for the roster lifetime. */
  categoryChecks: z
    .array(
      z.object({
        tradeId: z.string().min(1),
        checkedAt: z.string().min(1),
      }),
    )
    .default([]),
});
export type PlaceRoster = z.infer<typeof PlaceRosterSchema>;

export const PLACE_ROSTER_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type RosterSeed = {
  name: string;
  url: string;
  kind: "ov" | "sport" | "festivity" | "branche";
  publicPage?: string;
};

export type RosterMembership = {
  orgUrl: string;
  companyName: string;
  role: "member" | "sponsor";
};

/** Host plus path, so www and a trailing slash name the same page. */
export function rosterUrlKey(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.hostname.replace(/^www\./i, "").toLowerCase()}${path}`;
  } catch {
    return null;
  }
}

function rosterKey(raw: string): string {
  return rosterUrlKey(raw) ?? raw.trim().toLowerCase();
}

export function rosterOptOutKeys(roster: PlaceRoster | null): Set<string> {
  const keys = new Set<string>();
  if (!roster) return keys;
  for (const org of roster.organizations) {
    if (!org.optOut) continue;
    const key = rosterUrlKey(org.url);
    if (key) keys.add(key);
  }
  for (const source of roster.sourceRegister) {
    if (!source.optOut) continue;
    const key = rosterUrlKey(source.url);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Merge a find onto the row for this postcode.
 * The same URL is not added twice. An opt-out already on the row stays.
 */
export function freshCategoryCheck(
  roster: PlaceRoster | null,
  tradeId: string,
  now = Date.now(),
): boolean {
  const row = roster?.categoryChecks.find((check) => check.tradeId === tradeId);
  if (!row) return false;
  const at = Date.parse(row.checkedAt);
  return Number.isFinite(at) && now - at < PLACE_ROSTER_TTL_MS;
}

export function mergePlaceRoster(args: {
  existing: PlaceRoster | null;
  postcode4: string;
  gemeente?: string;
  placeLabel?: string;
  seeds: readonly RosterSeed[];
  memberships: readonly RosterMembership[];
  categoryCheck?: { tradeId: string };
  now?: number;
}): PlaceRoster {
  const now = args.now ?? Date.now();
  const stamped = new Date(now).toISOString();
  const orgs = new Map<string, PlaceRoster["organizations"][number]>();
  for (const org of args.existing?.organizations ?? []) {
    orgs.set(rosterKey(org.url), {
      ...org,
      members: [...org.members],
      sponsors: [...org.sponsors],
    });
  }
  for (const seed of args.seeds) {
    const key = rosterKey(seed.url);
    if (orgs.has(key)) continue;
    orgs.set(key, {
      id: key,
      name: seed.name,
      url: seed.url,
      kind: seed.kind,
      optOut: false,
      lastRead: stamped,
      members: [],
      sponsors: [],
    });
  }
  for (const membership of args.memberships) {
    const key = rosterKey(membership.orgUrl);
    let org = orgs.get(key);
    if (!org) {
      org = {
        id: key,
        name: membership.orgUrl,
        url: membership.orgUrl,
        kind: "ov",
        optOut: false,
        lastRead: stamped,
        members: [],
        sponsors: [],
      };
      orgs.set(key, org);
    }
    const list = membership.role === "sponsor" ? org.sponsors : org.members;
    const seen = membership.companyName.trim().toLowerCase();
    if (!seen || list.some((item) => item.name.trim().toLowerCase() === seen)) continue;
    list.push({ name: membership.companyName.trim(), observedAt: stamped });
  }
  const checks = [...(args.existing?.categoryChecks ?? [])];
  if (args.categoryCheck?.tradeId) {
    const next = { tradeId: args.categoryCheck.tradeId, checkedAt: stamped };
    const index = checks.findIndex((check) => check.tradeId === next.tradeId);
    if (index >= 0) checks[index] = next;
    else checks.push(next);
  }
  const source = [...(args.existing?.sourceRegister ?? [])];
  for (const seed of args.seeds) {
    const key = rosterKey(seed.publicPage || seed.url);
    if (source.some((item) => rosterKey(item.url) === key)) continue;
    source.push({
      url: seed.publicPage || seed.url,
      kind: seed.kind,
      optOut: false,
      tosChecked: false,
      lastRead: stamped,
    });
  }
  return PlaceRosterSchema.parse({
    postcode4: args.postcode4,
    gemeente: args.gemeente ?? args.existing?.gemeente,
    placeLabel: args.placeLabel ?? args.existing?.placeLabel,
    builtAt: args.existing?.builtAt ?? stamped,
    expiresAt: new Date(now + PLACE_ROSTER_TTL_MS).toISOString(),
    organizations: [...orgs.values()],
    sourceRegister: source,
    categoryChecks: checks,
  });
}
