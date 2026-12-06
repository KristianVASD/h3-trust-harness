import type { HhhRecommendApproved } from "@h3-trust/schema";

/** One delivery of the approved company. A missing base URL stays on the desk for a retry. */
export async function postRecommendApproved(
  body: HhhRecommendApproved,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const base = process.env.HHH_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
  const token = process.env.H3_HHH_TOKEN?.trim() ?? "";
  if (!base) return { ok: false, error: "HHH_API_BASE_URL is not set" };
  if (!token) return { ok: false, error: "H3_HHH_TOKEN is not set" };
  try {
    const res = await fetch(`${base}/api/h3/recommend/result`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: `HHH returned ${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not reach HHH" };
  }
}
