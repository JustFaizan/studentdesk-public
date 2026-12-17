import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuthAllowPasswordChange } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { institutionalEmail } from "./institution";
import {
  defaultPasswordFromDob,
  genericPasswordIssue,
  profilePasswordIssue,
} from "./password-policy";

const ComputerCode = z
  .string()
  .trim()
  .min(3)
  .max(20)
  .regex(/^[A-Za-z0-9]+$/)
  .transform((s) => s.toUpperCase());

const SignInInput = z.object({
  computerCode: ComputerCode,
  password: z.string().min(1).max(128),
});

const ChangePasswordInput = z.object({
  otp: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(72),
});

const ForgotRequestInput = z.object({ computerCode: ComputerCode });

const ForgotResetInput = z.object({
  computerCode: ComputerCode,
  otp: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(72),
});

const GENERIC_AUTH_ERROR = "Invalid credentials or session expired";
const FORGOT_GENERIC_MESSAGE =
  "If this Computer Code is registered, a 6-digit verification code has been sent to the institutional e-mail on record.";

/** Synthetic login e-mail: enrollment code for students, computer code otherwise. */
function toSyntheticEmail(enrollmentCode: string | null, computerCode: string) {
  return `${(enrollmentCode || computerCode).toLowerCase()}@studentdesk.local`;
}

export const signInWithCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => SignInInput.parse(input))
  .handler(async ({ data }) => {
    const { createClient } = await import("@supabase/supabase-js");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent, clearEvents, clientKey } = await import("./rate-limit.server");

    const supabaseUrl = process.env["SUPABASE_URL"];
    const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!supabaseUrl || !publishableKey) {
      console.error("[auth] missing Supabase env");
      throw new Error("Service temporarily unavailable");
    }

    const codeBucket = `signin:code:${data.computerCode}`;
    const ipBucket = `signin:ip:${await clientKey(getRequest())}`;
    await assertWithinLimits([
      { bucket: codeBucket, max: 5, windowSec: 15 * 60 },
      { bucket: ipBucket, max: 30, windowSec: 15 * 60 },
    ]);

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, enrollment_code, computer_code, must_change_password, dob")
      .eq("computer_code", data.computerCode)
      .maybeSingle();

    if (!profile) {
      await recordEvent([codeBucket, ipBucket]);
      throw new Error(GENERIC_AUTH_ERROR);
    }

    const client = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signInData, error: signInError } = await client.auth.signInWithPassword({
      email: toSyntheticEmail(profile.enrollment_code, profile.computer_code),
      password: data.password,
    });

    if (signInError || !signInData.session) {
      await recordEvent([codeBucket, ipBucket]);
      throw new Error(GENERIC_AUTH_ERROR);
    }

    // A password change is mandatory when the flag is set OR the credential that just worked is the
    // default one (date of birth, DD-MM-YYYY). The flag is persisted so the server middleware keeps
    // rejecting every other API with HTTP 403 until the password has really been changed.
    const usedDefaultPassword = data.password === defaultPasswordFromDob(profile.dob);
    const mustChangePassword = profile.must_change_password || usedDefaultPassword;
    if (mustChangePassword && !profile.must_change_password) {
      const { error: flagError } = await supabaseAdmin
        .from("profiles")
        .update({ must_change_password: true })
        .eq("id", profile.id);
      if (flagError) {
        // Never let the user in with a default password if the flag could not be stored.
        console.error("[auth] could not persist must_change_password", flagError);
        throw new Error("Service temporarily unavailable");
      }
    }

    await clearEvents(codeBucket);
    return {
      session: {
        access_token: signInData.session.access_token,
        refresh_token: signInData.session.refresh_token,
        expires_at: signInData.session.expires_at,
      },
      mustChangePassword,
    };
  });

/** Step 1 of the password change: e-mail a 6-digit OTP to the institutional address on record. */
export const requestPasswordChangeOtp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuthAllowPasswordChange])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent } = await import("./rate-limit.server");
    const { issueOtp } = await import("./otp.server");
    const { sendEmail, maskEmail, devEchoEnabled } = await import("./mailer.server");

    const bucket = `otp-send:${context.userId}`;
    await assertWithinLimits([{ bucket, max: 3, windowSec: 10 * 60 }]);

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("email, full_name, enrollment_code")
      .eq("id", context.userId)
      .maybeSingle();
    const to = profile ? institutionalEmail(profile) : null;
    if (!profile || !to) throw new Error("No e-mail address is registered for this account. Contact the admin office.");

    await recordEvent([bucket]);
    const issued = await issueOtp(context.userId, "password_change");
    if (!issued) throw new Error("Could not send the verification code. Please try again.");
    const { code, expiresAt } = issued;
    const { delivered } = await sendEmail({
      to,
      subject: "StudentDesk verification code",
      text: `Hello ${profile.full_name},\n\nYour StudentDesk verification code is ${code}.\nIt expires in 15 minutes. If you did not request it, ignore this e-mail.`,
    });
    if (!delivered && !devEchoEnabled()) {
      console.error("[otp] e-mail delivery is not configured (set RESEND_API_KEY and MAIL_FROM)");
      throw new Error("Could not send the verification e-mail right now. Please try again later.");
    }
    return {
      sent: true,
      maskedEmail: maskEmail(to),
      expiresAt,
      ...(devEchoEnabled() ? { devCode: code } : {}),
    };
  });

/** Step 2: verify the OTP (single use) and set the new password. Also clears must_change_password. */
export const changePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuthAllowPasswordChange])
  .validator((input: unknown) => ChangePasswordInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent } = await import("./rate-limit.server");
    const { verifyOtp } = await import("./otp.server");

    const bucket = `otp-verify:${context.userId}`;
    await assertWithinLimits([{ bucket, max: 10, windowSec: 15 * 60 }]);

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("dob, computer_code, enrollment_code")
      .eq("id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error(GENERIC_AUTH_ERROR);

    // The caller is authenticated (and already knows their own DOB), so the account-specific check is safe here.
    const issue = genericPasswordIssue(data.newPassword, profile.computer_code) ?? profilePasswordIssue(data.newPassword, profile);
    if (issue) throw new Error(issue);

    const ok = await verifyOtp(context.userId, "password_change", data.otp);
    if (!ok) {
      await recordEvent([bucket]);
      throw new Error("Invalid or expired verification code.");
    }

    const { error } = await supabaseAdmin.auth.admin.updateUserById(context.userId, { password: data.newPassword });
    if (error) {
      console.error("[auth] password update failed", error);
      throw new Error("Could not update the password. Please try again.");
    }
    const { error: flagError } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", context.userId);
    if (flagError) {
      console.error("[auth] flag update failed", flagError);
      throw new Error("Could not update the password. Please try again.");
    }
    return { ok: true };
  });

/**
 * Forgot password, step 1 (public). Always answers with the same generic message so the endpoint cannot be
 * used to find out which Computer Codes exist. Rate limited per code and per client IP.
 */
export const requestForgotPasswordOtp = createServerFn({ method: "POST" })
  .validator((input: unknown) => ForgotRequestInput.parse(input))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent, clientKey } = await import("./rate-limit.server");
    const { issueOtp } = await import("./otp.server");
    const { sendEmail, devEchoEnabled } = await import("./mailer.server");

    const codeBucket = `forgot:code:${data.computerCode}`;
    const ipBucket = `forgot:ip:${await clientKey(getRequest())}`;
    await assertWithinLimits([
      { bucket: codeBucket, max: 3, windowSec: 10 * 60 },
      { bucket: ipBucket, max: 15, windowSec: 15 * 60 },
    ]);
    // Count every request, whether or not the code exists.
    await recordEvent([codeBucket, ipBucket]);

    const generic = { sent: true as const, message: FORGOT_GENERIC_MESSAGE };

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, email, enrollment_code")
      .eq("computer_code", data.computerCode)
      .maybeSingle();
    if (!profile) return generic;

    const to = institutionalEmail(profile);
    if (!to) {
      console.error("[auth] forgot-password: no e-mail on record for", data.computerCode);
      return generic;
    }

    const issued = await issueOtp(profile.id, "password_reset");
    if (!issued) return generic;
    const { code } = issued;
    const { delivered } = await sendEmail({
      to,
      subject: "StudentDesk password reset code",
      text: `Hello ${profile.full_name},\n\nYour StudentDesk password reset code is ${code}.\nIt expires in 15 minutes. If you did not request a reset, ignore this e-mail - your password has not changed.`,
    });
    if (!delivered && !devEchoEnabled()) {
      console.error("[otp] e-mail delivery is not configured (set RESEND_API_KEY and MAIL_FROM)");
      throw new Error("Could not send the verification e-mail right now. Please try again later.");
    }
    return { ...generic, ...(devEchoEnabled() ? { devCode: code } : {}) };
  });

/** Forgot password, step 2 (public): verify the OTP, set the new password, clear must_change_password. */
export const resetPasswordWithOtp = createServerFn({ method: "POST" })
  .validator((input: unknown) => ForgotResetInput.parse(input))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent, clearEvents, clientKey } = await import("./rate-limit.server");
    const { verifyOtp } = await import("./otp.server");

    const codeBucket = `forgot-verify:code:${data.computerCode}`;
    const ipBucket = `forgot-verify:ip:${await clientKey(getRequest())}`;
    await assertWithinLimits([
      { bucket: codeBucket, max: 10, windowSec: 15 * 60 },
      { bucket: ipBucket, max: 30, windowSec: 15 * 60 },
    ]);

    // Account-independent rules first: they cannot leak anything about the account.
    const early = genericPasswordIssue(data.newPassword, data.computerCode);
    if (early) throw new Error(early);

    const INVALID = "Invalid or expired verification code.";
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, dob, computer_code, enrollment_code")
      .eq("computer_code", data.computerCode)
      .maybeSingle();
    if (!profile) {
      await recordEvent([codeBucket, ipBucket]);
      throw new Error(INVALID);
    }

    const ok = await verifyOtp(profile.id, "password_reset", data.otp);
    if (!ok) {
      await recordEvent([codeBucket, ipBucket]);
      throw new Error(INVALID);
    }

    // Only after the OTP is proven do we compare against the account's own DOB / codes.
    const issue = profilePasswordIssue(data.newPassword, profile);
    if (issue) throw new Error(`${issue} Request a new code and try again.`);

    const { error } = await supabaseAdmin.auth.admin.updateUserById(profile.id, { password: data.newPassword });
    if (error) {
      console.error("[auth] password reset failed", error);
      throw new Error("Could not update the password. Please try again.");
    }
    const { error: flagError } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", profile.id);
    if (flagError) {
      console.error("[auth] flag update failed", flagError);
      throw new Error("Could not update the password. Please try again.");
    }
    await clearEvents(codeBucket);
    return { ok: true as const };
  });

export const getCurrentProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuthAllowPasswordChange])
  .handler(async ({ context }) => {
    const { data: profile, error } = await context.supabase
      .from("profiles")
      .select("id, full_name, email, enrollment_code, computer_code, role, branch, year, sem, batch_year, must_change_password")
      .eq("id", context.userId)
      .single();

    if (error || !profile) throw new Error(GENERIC_AUTH_ERROR);

    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);

    return { ...profile, roles: (roles ?? []).map((r) => r.role) };
  });

export const signOut = createServerFn({ method: "POST" }).handler(async () => {
  return { ok: true };
});
