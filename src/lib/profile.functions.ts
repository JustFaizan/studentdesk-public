import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText, stripHtml } from "./sanitize";
import { MAX_UPLOAD_BYTES, safeFileName, sniffFile } from "./file-sniff";
import { institutionalEmail } from "./institution";
import {
  ChangesSchema,
  EDITABLE_FIELD_KEYS,
  PROOF_TYPE_VALUES,
  canonical,
  fieldMatchesOcr,
  type EditableFieldKey,
  type FieldValue,
  type ProfileChanges,
} from "./profile-fields";

const BUCKET = "documents";
const MAX_OCR_CHARS = 30_000;

type StudentDetailsInsert = import("@/integrations/supabase/types").Database["public"]["Tables"]["student_profile_details"]["Insert"];

/** "" -> null, everything else unchanged; produces the row shape for student_profile_details. */
function toDetailsRow(studentId: string, changes: ProfileChanges): StudentDetailsInsert {
  const row: Record<string, unknown> = { student_id: studentId };
  for (const key of EDITABLE_FIELD_KEYS) {
    if (!(key in changes)) continue;
    const v = changes[key] as FieldValue | undefined;
    row[key] = v === "" || v === undefined ? null : v;
  }
  return row as StudentDetailsInsert;
}

async function applyChanges(studentId: string, changes: ProfileChanges) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("student_profile_details")
    .upsert(toDetailsRow(studentId, changes), { onConflict: "student_id" });
  if (error) throw error;
}

async function requireStaff(supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>, userId: string) {
  const { data: me } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "faculty")) throw new Error("Unauthorized");
  return me;
}

// --------------------------------------------------------------------------- student side

/** Locked registrar records + editable details + the student's own change history. */
export const getMyProfileDetails = createServerFn({ method: "GET" })
  .middleware([featureGuard("profile"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // contact_number / caste_category are not readable by the browser client, so the (own-row) read goes through the server.
    const { data: p, error } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, computer_code, enrollment_code, email, contact_number, role, branch, course, year, sem, caste_category, religion")
      .eq("id", context.userId)
      .single();
    if (error || !p) throw safeError(error, "Could not load your profile");

    const locked = {
      full_name: p.full_name,
      computer_code: p.computer_code,
      enrollment_code: p.enrollment_code,
      institutional_email: institutionalEmail(p),
      contact_number: p.contact_number,
      department: p.branch,
      course: p.course,
      year: p.year,
      sem: p.sem,
      category: p.caste_category,
      religion: p.religion,
    };

    if (p.role !== "student") {
      return { role: p.role, locked, details: null, requests: [] };
    }

    const { data: details } = await context.supabase
      .from("student_profile_details")
      .select("*")
      .eq("student_id", context.userId)
      .maybeSingle();

    const { data: requests, error: reqError } = await context.supabase
      .from("profile_change_requests")
      .select("id, requested_changes, status, requires_approval, reviewer_remarks, created_at, reviewed_at, proof_type")
      .eq("student_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(15);
    if (reqError) throw safeError(reqError, "Could not load your requests");

    return { role: p.role, locked, details: details ?? null, requests: requests ?? [] };
  });

/**
 * Submit edits to the editable profile fields together with a supporting proof document.
 *
 * The browser runs OCR on the proof and sends the extracted text. The server recomputes, per changed field,
 * whether the text supports the value. If every changed value is supported, the change is applied at once;
 * if the student edited / overrode anything the proof does not show (or the proof cannot be read, e.g. a PDF),
 * the request is stored as `pending` and goes to the Admin / Faculty approval queue (requires_approval = true).
 *
 * NOTE: the OCR text comes from the client. Set PROFILE_REQUIRE_REVIEW_ALL=true to send every request to a
 * human reviewer regardless of the OCR result.
 */
export const submitProfileChange = createServerFn({ method: "POST" })
  .middleware([featureGuard("profile"), requireSupabaseAuth])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Invalid request");

    let rawChanges: unknown;
    try {
      rawChanges = JSON.parse(String(input.get("changes") ?? "{}"));
    } catch {
      throw new Error("Invalid changes");
    }
    const changes = ChangesSchema.parse(rawChanges);
    const proofType = z.enum(PROOF_TYPE_VALUES).parse(String(input.get("proofType") ?? ""));
    const ocrText = stripHtml(String(input.get("ocrText") ?? "")).slice(0, MAX_OCR_CHARS).trim();

    const proof = input.get("proof");
    if (!(proof instanceof File) || proof.size === 0) throw new Error("A supporting proof document is required");
    if (proof.size > MAX_UPLOAD_BYTES) throw new Error("Proof file too large (max 10 MB)");
    return { changes, proofType, ocrText, proof };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertWithinLimits, recordEvent } = await import("./rate-limit.server");

    const { data: me } = await context.supabase.from("profiles").select("role").eq("id", context.userId).maybeSingle();
    if (!me || me.role !== "student") throw new Error("Only students can update these details");

    const bucket = `profile-change:${context.userId}`;
    await assertWithinLimits([{ bucket, max: 10, windowSec: 60 * 60 }]);

    // What actually changes compared with the stored values?
    const { data: current } = await supabaseAdmin
      .from("student_profile_details")
      .select("*")
      .eq("student_id", context.userId)
      .maybeSingle();
    const previous: Partial<Record<EditableFieldKey, FieldValue>> = {};
    const effective: ProfileChanges = {};
    for (const key of EDITABLE_FIELD_KEYS) {
      if (!(key in data.changes)) continue;
      const next = data.changes[key] as FieldValue | undefined;
      const old = (current?.[key] ?? null) as FieldValue;
      if (canonical(next) === canonical(old)) continue;
      (effective as Record<string, unknown>)[key] = next;
      previous[key] = old;
    }
    const changedKeys = Object.keys(effective) as EditableFieldKey[];
    if (changedKeys.length === 0) throw new Error("Nothing has changed");

    // Proof: PDF / PNG / JPEG only, verified by magic bytes.
    const buffer = new Uint8Array(await data.proof.arrayBuffer());
    if (buffer.byteLength > MAX_UPLOAD_BYTES) throw new Error("Proof file too large (max 10 MB)");
    const detected = sniffFile(buffer);
    if (!detected) throw new Error("The proof must be a PDF, PNG or JPEG file");

    // Per-field verification. Only images can carry browser OCR text; PDFs always need a reviewer.
    const ocrUsable = detected.kind === "image";
    const ocrMatches: Record<string, boolean> = {};
    for (const key of changedKeys) {
      ocrMatches[key] = ocrUsable && fieldMatchesOcr(key, effective[key] as FieldValue, data.ocrText);
    }
    const reviewAll = process.env["PROFILE_REQUIRE_REVIEW_ALL"] === "true";
    const requiresApproval = reviewAll || changedKeys.some((k) => !ocrMatches[k]);

    await recordEvent([bucket]);

    const path = `profile-proofs/${context.userId}/${crypto.randomUUID()}-${safeFileName(data.proof.name, detected.ext)}`;
    const { error: uploadError } = await supabaseAdmin.storage.from(BUCKET).upload(path, buffer, { contentType: detected.mime });
    if (uploadError) throw safeError(uploadError, "Could not upload the proof document");

    const now = new Date().toISOString();
    const { data: inserted, error: insertError } = await supabaseAdmin
      .from("profile_change_requests")
      .insert({
        student_id: context.userId,
        requested_changes: effective as Json,
        previous_values: previous as Json,
        ocr_raw_text: data.ocrText || null,
        ocr_matches: ocrMatches as Json,
        proof_type: data.proofType,
        proof_file_path: path,
        requires_approval: requiresApproval,
        status: requiresApproval ? "pending" : "approved",
        reviewed_at: requiresApproval ? null : now,
        reviewer_remarks: requiresApproval ? null : "Verified automatically against the uploaded proof (OCR).",
      })
      .select("id")
      .single();
    if (insertError || !inserted) {
      await supabaseAdmin.storage.from(BUCKET).remove([path]);
      throw safeError(insertError, "Could not save your request");
    }

    if (!requiresApproval) {
      try {
        await applyChanges(context.userId, effective);
      } catch (err) {
        await supabaseAdmin
          .from("profile_change_requests")
          .update({ status: "rejected", reviewed_at: new Date().toISOString(), reviewer_remarks: "System error while applying the change. Please submit again." })
          .eq("id", inserted.id);
        throw safeError(err, "Could not apply your changes");
      }
    }

    return {
      id: inserted.id,
      status: requiresApproval ? ("pending" as const) : ("approved" as const),
      requiresApproval,
      verifiedFields: changedKeys.filter((k) => ocrMatches[k]),
      unverifiedFields: changedKeys.filter((k) => !ocrMatches[k]),
    };
  });

/** Signed link to a proof document: the student who uploaded it, or staff (RLS decides). */
export const getProfileProofUrl = createServerFn({ method: "GET" })
  .middleware([featureGuard("profile"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: req, error } = await context.supabase
      .from("profile_change_requests")
      .select("proof_file_path")
      .eq("id", data.requestId)
      .single();
    if (error || !req) throw new Error("Request not found");

    const { data: urlData, error: urlError } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(req.proof_file_path, 3600);
    if (urlError || !urlData) throw safeError(urlError, "Could not create download link");
    return { url: urlData.signedUrl };
  });

// --------------------------------------------------------------------------- staff side

export const listProfileChangeRequests = createServerFn({ method: "GET" })
  .middleware([featureGuard("profileApprovals"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ scope: z.enum(["pending", "reviewed"]) }).parse(input))
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);

    let query = context.supabase
      .from("profile_change_requests")
      .select(
        "*, student:profiles!profile_change_requests_student_id_fkey(full_name, computer_code, enrollment_code, branch, year), reviewer:profiles!profile_change_requests_reviewer_id_fkey(full_name, computer_code)",
      );
    query = data.scope === "pending" ? query.eq("status", "pending").order("created_at", { ascending: true }) : query.neq("status", "pending").order("reviewed_at", { ascending: false });
    const { data: rows, error } = await query.limit(100);
    if (error) throw safeError(error, "Could not load requests");
    return rows ?? [];
  });

export const reviewProfileChange = createServerFn({ method: "POST" })
  .middleware([featureGuard("profileApprovals"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        decision: z.enum(["approve", "reject"]),
        remarks: safeText(500).optional(),
      })
      .refine((v) => v.decision === "approve" || (v.remarks ?? "").length > 0, { message: "Please give a reason for rejecting" })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Claim the request atomically: only one reviewer can move it out of `pending`.
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("profile_change_requests")
      .update({
        status: data.decision === "approve" ? "approved" : "rejected",
        reviewer_id: context.userId,
        reviewer_remarks: data.remarks || null,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.requestId)
      .eq("status", "pending")
      .select("id, student_id, requested_changes")
      .maybeSingle();
    if (claimError) throw safeError(claimError, "Could not update the request");
    if (!claimed) throw new Error("This request has already been reviewed");

    if (data.decision === "approve") {
      const parsed = ChangesSchema.safeParse(claimed.requested_changes);
      try {
        if (!parsed.success) throw new Error("Stored request is invalid");
        await applyChanges(claimed.student_id, parsed.data);
      } catch (err) {
        // Put it back so it can be reviewed again.
        await supabaseAdmin
          .from("profile_change_requests")
          .update({ status: "pending", reviewer_id: null, reviewer_remarks: null, reviewed_at: null })
          .eq("id", claimed.id);
        throw safeError(err, "Could not apply the change to the student's profile");
      }
    }
    return { ok: true as const };
  });
