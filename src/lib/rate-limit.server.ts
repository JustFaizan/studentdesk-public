import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type Limit = { bucket: string; max: number; windowSec: number };

async function count(bucket: string, windowSec: number) {
  const since = new Date(Date.now() - windowSec * 1000).toISOString();
  const { count: n, error } = await supabaseAdmin
    .from("rate_limit_events")
    .select("id", { count: "exact", head: true })
    .eq("bucket", bucket)
    .gte("created_at", since);
  if (error) throw error;
  return n ?? 0;
}

/** Throws a generic error when any bucket already reached its limit. */
export async function assertWithinLimits(limits: Limit[]) {
  for (const l of limits) {
    if ((await count(l.bucket, l.windowSec)) >= l.max) {
      throw new Error("Too many attempts. Please wait a few minutes and try again.");
    }
  }
}

export async function recordEvent(buckets: string[]) {
  await supabaseAdmin.from("rate_limit_events").insert(buckets.map((bucket) => ({ bucket })));
  // Out-of-band, indexed pruning (rate_limit_events_created_at_idx): never awaited, never blocks the request.
  if (Math.random() < 0.02) {
    void Promise.resolve(supabaseAdmin.rpc("prune_rate_limit_events")).catch(() => undefined);
  }
}

export async function clearEvents(bucket: string) {
  await supabaseAdmin.from("rate_limit_events").delete().eq("bucket", bucket);
}

export async function sha256Hex(value: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function clientKey(request: Request | undefined) {
  const h = request?.headers;
  // Prefer headers set by the platform edge (not client-controllable); x-forwarded-for is the last resort.
  const ip =
    h?.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h?.get("cf-connecting-ip") ||
    h?.get("x-real-ip") ||
    h?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  return sha256Hex(ip);
}
