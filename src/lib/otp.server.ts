import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type OtpPurpose = "password_change" | "password_reset" | "marksheet_handover";
const TTL_MIN: Record<OtpPurpose, number> = { password_change: 15, password_reset: 15, marksheet_handover: 25 };
const MAX_ATTEMPTS = 5;

function generateCode() {
  const limit = 4294967296 - (4294967296 % 1_000_000); // rejection sampling: no modulo bias
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while ((buf[0] as number) >= limit);
  return String((buf[0] as number) % 1_000_000).padStart(6, "0");
}

async function hmacHex(message: string) {
  const secret = process.env["OTP_HASH_SECRET"] || process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) {
    throw new Error("[Security Critical] OTP_HASH_SECRET or SUPABASE_SERVICE_ROLE_KEY must be configured in environment");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const bind = (code: string, userId: string, purpose: OtpPurpose, refId: string | null) =>
  hmacHex(`${purpose}:${userId}:${refId ?? ""}:${code}`);

/**
 * Issue an OTP through the serialised `issue_otp` SQL function (advisory-locked per user/purpose/ref,
 * one active challenge at most).
 *  - onlyIfNoneActive = true  (automatic issuance): never replaces a live code; returns null if one exists.
 *  - onlyIfNoneActive = false (explicit user request): atomically retires the previous code and stores the new one.
 */
export async function issueOtp(
  userId: string,
  purpose: OtpPurpose,
  refId: string | null = null,
  opts: { onlyIfNoneActive?: boolean } = {},
) {
  const now = new Date();
  const code = generateCode();
  const expires = new Date(now.getTime() + TTL_MIN[purpose] * 60_000);
  const { data, error } = await supabaseAdmin.rpc("issue_otp", {
    p_user_id: userId,
    p_purpose: purpose,
    p_ref_id: refId as string,
    p_code_hash: await bind(code, userId, purpose, refId),
    p_created_at: now.toISOString(),
    p_expires_at: expires.toISOString(),
    p_only_if_none: opts.onlyIfNoneActive === true,
  });
  if (error) throw error;
  if (!data) return null; // a live code already exists (automatic path)
  return { code, expiresAt: expires.toISOString() };
}

/** Verify + consume (single use). Returns true on success. */
export async function verifyOtp(userId: string, purpose: OtpPurpose, code: string, refId: string | null = null) {
  if (!/^\d{6}$/.test(code)) return false;
  const { data: row } = await supabaseAdmin
    .from("otp_challenges")
    .select("id, code_hash, ref_id")
    .eq("user_id", userId)
    .eq("purpose", purpose)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return false;

  const { data: attempt } = await supabaseAdmin.rpc("otp_register_attempt", { p_id: row.id, p_max: MAX_ATTEMPTS });
  if (attempt === null || attempt === undefined) return false; // locked / expired

  const expected = row.code_hash;
  const given = await bind(code, userId, purpose, refId ?? row.ref_id);
  const refOk = refId === null || row.ref_id === refId;
  if (!safeEqual(expected, given) || !refOk) return false;

  const { data: used } = await supabaseAdmin
    .from("otp_challenges")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", row.id)
    .is("consumed_at", null)
    .select("id");
  return (used?.length ?? 0) === 1;
}

export async function hasActiveOtp(userId: string, purpose: OtpPurpose, refId: string) {
  const { data } = await supabaseAdmin
    .from("otp_challenges")
    .select("id, expires_at")
    .eq("user_id", userId)
    .eq("purpose", purpose)
    .eq("ref_id", refId)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? { active: true as const, expiresAt: data.expires_at } : { active: false as const, expiresAt: null };
}
