import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

/** The 9 gating checkpoints that staff can clear. Checkpoint 10 (student_section) is OTP-only. */
const STAFF_DEPARTMENTS = [
  "dept_library", "tnp", "sports", "dept_office", "hod",
  "central_library", "transport", "hostel", "accounts",
] as const;

const StartInput = z.object({
  usesTransport: z.boolean(),
  hostel: z.enum(["none", "boys", "girls"]),
});

const MarkInput = z
  .object({
    requestId: z.string().uuid(),
    departmentKey: z.enum(STAFF_DEPARTMENTS),
    status: z.enum(["cleared", "due_pending", "na", "pending"]),
    dueAmount: z.number().positive().max(10_000_000).optional(),
    remarks: safeText(500).optional(),
  })
  .refine((v) => (v.status === "due_pending") === (v.dueAmount !== undefined), {
    message: "A due amount is required for 'due pending' (and only for it)",
  });

async function emailHandoverOtp(studentId: string, code: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sendEmail } = await import("./mailer.server");
  const { data: p } = await supabaseAdmin.from("profiles").select("email, full_name").eq("id", studentId).maybeSingle();
  if (!p?.email) return false;
  const { delivered } = await sendEmail({
    to: p.email,
    subject: "StudentDesk: your marksheet hand-over code",
    text: `Hello ${p.full_name},\n\nAll your No-Dues checkpoints are cleared. Show this code at the Student Section counter to collect your final marksheet: ${code}\nIt is valid for 25 minutes. You can generate a fresh code from the No Dues page.`,
  });
  return delivered;
}

/** Called after any checkpoint change: when everything is cleared, issue the hand-over OTP once. */
async function maybeIssueHandoverOtp(requestId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { issueOtp } = await import("./otp.server");
  const { data: req } = await supabaseAdmin
    .from("no_dues_requests")
    .select("id, student_id, status")
    .eq("id", requestId)
    .maybeSingle();
  if (!req || req.status !== "cleared") return;
  // Serialised in SQL (advisory lock): if the student already holds a live code this is a no-op,
  // so the automatic issuance can never race with / replace a code the student just generated.
  const issued = await issueOtp(req.student_id, "marksheet_handover", req.id, { onlyIfNoneActive: true });
  if (issued) await emailHandoverOtp(req.student_id, issued.code); // the plain code is never returned to staff
}

async function getStaffContext(
  supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>,
  userId: string,
) {
  const { data: me } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "faculty")) throw new Error("Unauthorized");
  let actionable: string[] = [...STAFF_DEPARTMENTS];
  // Admins run the Student Section counter; so does the faculty coordinator mapped to `student_section`.
  let canDispense = me.role === "admin";
  if (me.role === "faculty") {
    const { data: rows } = await supabase.from("staff_departments").select("department_key").eq("profile_id", userId);
    const keys = (rows ?? []).map((r) => r.department_key);
    actionable = keys.filter((k) => k !== "student_section");
    canDispense = keys.includes("student_section");
  }
  return { role: me.role, actionable, canDispense };
}

// ---------------------------------------------------------------- student side

export const getMyNoDues = createServerFn({ method: "GET" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: departments, error: dErr } = await context.supabase
      .from("no_dues_departments")
      .select("*")
      .order("sort_order");
    if (dErr) throw safeError(dErr, "Could not load No Dues data");

    const { data: request } = await context.supabase
      .from("no_dues_requests")
      .select("*")
      .eq("student_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!request) return { departments: departments ?? [], request: null, checkpoints: [], otp: { active: false, expiresAt: null as string | null } };

    const { data: checkpoints } = await context.supabase
      .from("no_dues_checkpoints")
      .select("*")
      .eq("request_id", request.id);

    let otp: { active: boolean; expiresAt: string | null } = { active: false, expiresAt: null };
    if (request.status === "cleared") {
      const { hasActiveOtp } = await import("./otp.server");
      otp = await hasActiveOtp(context.userId, "marksheet_handover", request.id);
    }
    return { departments: departments ?? [], request, checkpoints: checkpoints ?? [], otp };
  });

export const startNoDuesRequest = createServerFn({ method: "POST" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .validator((input: unknown) => StartInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: me } = await context.supabase.from("profiles").select("role").eq("id", context.userId).maybeSingle();
    if (!me || me.role !== "student") throw new Error("Only students can start a No Dues request");

    const { data: open } = await supabaseAdmin
      .from("no_dues_requests")
      .select("id")
      .eq("student_id", context.userId)
      .neq("status", "dispensed")
      .maybeSingle();
    if (open) throw new Error("You already have an active No Dues request");

    // One atomic SQL call: request + all 10 checkpoints commit together or not at all.
    const { data: id, error } = await supabaseAdmin.rpc("start_no_dues_request", {
      p_student_id: context.userId,
      p_uses_transport: data.usesTransport,
      p_hostel: data.hostel,
    });
    if (error?.code === "23505") throw new Error("You already have an active No Dues request");
    if (error || !id) throw safeError(error, "Could not start the request");
    return { id };
  });

/** Student fetches (or regenerates) the hand-over OTP; the code is shown once and e-mailed. */
export const issueHandoverOtp = createServerFn({ method: "POST" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent } = await import("./rate-limit.server");
    const { issueOtp } = await import("./otp.server");

    const { data: req } = await supabaseAdmin
      .from("no_dues_requests")
      .select("id, status")
      .eq("student_id", context.userId)
      .neq("status", "dispensed")
      .maybeSingle();
    if (!req || req.status !== "cleared") throw new Error("All checkpoints must be cleared first");

    const bucket = `otp-send:${context.userId}:handover`;
    await assertWithinLimits([{ bucket, max: 5, windowSec: 10 * 60 }]);
    await recordEvent([bucket]);

    const issued = await issueOtp(context.userId, "marksheet_handover", req.id);
    if (!issued) throw new Error("Could not generate the code. Please try again.");
    const { code, expiresAt } = issued;
    const emailed = await emailHandoverOtp(context.userId, code);
    return { code, expiresAt, emailed };
  });

// ------------------------------------------------------------------ staff side

export const listNoDuesForStaff = createServerFn({ method: "GET" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const staff = await getStaffContext(context.supabase, context.userId);
    const { data: departments } = await context.supabase.from("no_dues_departments").select("*").order("sort_order");

    const { data, error } = await context.supabase
      .from("no_dues_requests")
      .select(
        "*, student:profiles!no_dues_requests_student_id_fkey(full_name, computer_code, enrollment_code, branch), checkpoints:no_dues_checkpoints(*)",
      )
      .neq("status", "dispensed")
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) throw safeError(error, "Could not load requests");

    return { ...staff, departments: departments ?? [], requests: data ?? [] };
  });

export const markNoDuesCheckpoint = createServerFn({ method: "POST" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .validator((input: unknown) => MarkInput.parse(input))
  .handler(async ({ data, context }) => {
    const staff = await getStaffContext(context.supabase, context.userId);
    if (!staff.actionable.includes(data.departmentKey)) throw new Error("You are not assigned to this department");

    if (data.status === "na") {
      const { data: dept } = await context.supabase
        .from("no_dues_departments")
        .select("is_conditional")
        .eq("key", data.departmentKey)
        .maybeSingle();
      if (!dept?.is_conditional) throw new Error("This checkpoint cannot be marked N/A");
    }

    // RLS (can_clear_department) is the second line of defence; the DB trigger stamps cleared_by/at.
    const { data: row, error } = await context.supabase
      .from("no_dues_checkpoints")
      .update({
        status: data.status,
        due_amount: data.status === "due_pending" ? (data.dueAmount ?? null) : null,
        remarks: data.remarks ?? null,
      })
      .eq("request_id", data.requestId)
      .eq("department_key", data.departmentKey)
      .select("request_id")
      .maybeSingle();
    if (error) throw safeError(error, "Could not update the checkpoint");
    if (!row) throw new Error("Checkpoint not found or not permitted");

    await maybeIssueHandoverOtp(data.requestId);
    return { ok: true };
  });

// ------------------------------------------------- Student Section desk (clerk)

async function requireCounterStaff(supabase: Parameters<typeof getStaffContext>[0], userId: string) {
  const staff = await getStaffContext(supabase, userId);
  if (!staff.canDispense) throw new Error("Only Student Section staff can use the counter");
  return staff;
}

export const lookupNoDuesByComputerCode = createServerFn({ method: "GET" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ computerCode: z.string().trim().min(3).max(20).regex(/^[A-Za-z0-9]+$/).transform((s) => s.toUpperCase()) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireCounterStaff(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: student } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, computer_code, enrollment_code, branch")
      .eq("computer_code", data.computerCode)
      .eq("role", "student")
      .maybeSingle();
    if (!student) throw new Error("No student found with this computer code");

    const { data: request } = await supabaseAdmin
      .from("no_dues_requests")
      .select("*")
      .eq("student_id", student.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: departments } = await supabaseAdmin.from("no_dues_departments").select("*").order("sort_order");
    const { data: checkpoints } = request
      ? await supabaseAdmin.from("no_dues_checkpoints").select("*").eq("request_id", request.id)
      : { data: [] };

    return {
      student: { full_name: student.full_name, computer_code: student.computer_code, enrollment_code: student.enrollment_code, branch: student.branch },
      request: request ?? null,
      departments: departments ?? [],
      checkpoints: checkpoints ?? [],
      allCleared: request?.status === "cleared",
    };
  });

export const dispenseMarksheet = createServerFn({ method: "POST" })
  .middleware([featureGuard("nodues"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ requestId: z.string().uuid(), otp: z.string().regex(/^\d{6}$/) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireCounterStaff(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent } = await import("./rate-limit.server");
    const { verifyOtp } = await import("./otp.server");

    const bucket = `otp-verify:handover:${data.requestId}`;
    await assertWithinLimits([{ bucket, max: 10, windowSec: 15 * 60 }]);

    const { data: req } = await supabaseAdmin
      .from("no_dues_requests")
      .select("id, student_id, status")
      .eq("id", data.requestId)
      .maybeSingle();
    if (!req) throw new Error("Request not found");
    if (req.status === "dispensed") throw new Error("Marksheet already dispensed");
    if (req.status !== "cleared") throw new Error("Dues are not fully cleared yet");

    const ok = await verifyOtp(req.student_id, "marksheet_handover", data.otp, req.id);
    if (!ok) {
      await recordEvent([bucket]);
      throw new Error("Invalid or expired OTP");
    }

    const { error: cpError } = await supabaseAdmin
      .from("no_dues_checkpoints")
      .update({ status: "cleared", cleared_by: context.userId })
      .eq("request_id", req.id)
      .eq("department_key", "student_section");
    if (cpError) throw safeError(cpError, "Could not complete the hand-over");

    const { error } = await supabaseAdmin
      .from("no_dues_requests")
      .update({ status: "dispensed", dispensed_at: new Date().toISOString(), dispensed_by: context.userId })
      .eq("id", req.id)
      .eq("status", "cleared");
    if (error) throw safeError(error, "Could not complete the hand-over");
    return { ok: true };
  });
