import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PlaceRosterSchema,
  mergePlaceRoster,
  type PlaceRoster,
  type RosterMembership,
  type RosterSeed,
} from "@h3-trust/schema";

async function readRosterRow(
  admin: SupabaseClient,
  postcode4: string,
): Promise<PlaceRoster | null> {
  const { data, error } = await admin
    .from("place_rosters")
    .select("payload")
    .eq("postcode4", postcode4)
    .maybeSingle();
  if (error || !data) return null;
  const parsed = PlaceRosterSchema.safeParse((data as { payload?: unknown }).payload);
  return parsed.success ? parsed.data : null;
}

function stillFresh(roster: PlaceRoster): boolean {
  const expires = Date.parse(roster.expiresAt);
  return Number.isFinite(expires) && expires > Date.now();
}

/** A missing table or an expired roster leaves the company list unchanged. */
export async function readPlaceRoster(
  admin: SupabaseClient,
  postcode4: string,
): Promise<{ fresh: boolean; organizations: number }> {
  try {
    const roster = await readRosterRow(admin, postcode4);
    if (!roster || !stillFresh(roster)) return { fresh: false, organizations: 0 };
    return { fresh: true, organizations: roster.organizations.length };
  } catch {
    return { fresh: false, organizations: 0 };
  }
}

/** The current row, including an expired one, so an opt-out is not forgotten. */
export async function loadPlaceRoster(
  admin: SupabaseClient,
  postcode4: string,
  freshOnly = false,
): Promise<PlaceRoster | null> {
  try {
    const roster = await readRosterRow(admin, postcode4);
    if (!roster) return null;
    if (freshOnly && !stillFresh(roster)) return null;
    return roster;
  } catch {
    return null;
  }
}

/**
 * Add organisations and members from this search.
 * A write error is reported and does not fail the job.
 */
export async function updatePlaceRoster(
  admin: SupabaseClient,
  args: {
    postcode4?: string;
    gemeente?: string;
    placeLabel?: string;
    seeds: readonly RosterSeed[];
    memberships: readonly RosterMembership[];
    categoryCheck?: { tradeId: string };
  },
): Promise<boolean> {
  const marking = Boolean(args.categoryCheck?.tradeId);
  if (!args.postcode4 || (args.seeds.length === 0 && args.memberships.length === 0 && !marking)) {
    return true;
  }
  try {
    const existing = await loadPlaceRoster(admin, args.postcode4, false);
    const merged = mergePlaceRoster({
      existing,
      postcode4: args.postcode4,
      gemeente: args.gemeente,
      placeLabel: args.placeLabel,
      seeds: args.seeds,
      memberships: args.memberships,
      categoryCheck: args.categoryCheck,
    });
    const { error } = await admin.from("place_rosters").upsert(
      {
        postcode4: args.postcode4,
        payload: merged,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "postcode4" },
    );
    return !error;
  } catch {
    return false;
  }
}
