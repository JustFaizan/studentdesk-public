import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";
import { MAX_UPLOAD_BYTES, safeFileName, sniffFile } from "./file-sniff";

const BUCKET = "documents";

const CERT_TYPES = ["bonafide", "rank", "recommendation", "character", "fee"] as const;
const RequestInput = z.object({
  type: z.enum(CERT_TYPES),
  purpose: safeText(500).optional(),
});

/**
 * New certificate request. Sent as multipart form data so a student can optionally attach the prescribed
 * format/template (PDF, image or Word, max 10 MB) that an external organisation requires.
 */
export const requestCertificate = createServerFn({ method: "POST" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Invalid request");
    const fields = RequestInput.parse({
      type: String(input.get("type") ?? ""),
      purpose: input.get("purpose") === null ? undefined : String(input.get("purpose")),
    });
    const file = input.get("template");
    if (file !== null && !(file instanceof File)) throw new Error("Invalid template file");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD_BYTES) throw new Error("Template file too large (max 10 MB)");
      return { ...fields, template: file };
    }
    return { ...fields, template: null };
  })
  .handler(async ({ data, context }) => {
    const payload: Record<string, string> = { purpose: data.purpose ?? "" };
    let uploadedPath: string | null = null;

    if (data.template) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const buffer = new Uint8Array(await data.template.arrayBuffer());
      if (buffer.byteLength > MAX_UPLOAD_BYTES) throw new Error("Template file too large (max 10 MB)");
      const detected = sniffFile(buffer, { allowWord: true });
      if (!detected) throw new Error("Template must be a PDF, PNG, JPEG or Word (.doc/.docx) file");

      const safeName = safeFileName(data.template.name, detected.ext);
      uploadedPath = `certificates/templates/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(uploadedPath, buffer, { contentType: detected.mime });
      if (uploadError) throw safeError(uploadError, "Could not upload the template file");

      payload["template_file_path"] = uploadedPath;
      payload["template_file_name"] = safeName;
      payload["template_mime"] = detected.mime;
    }

    const { data: req, error } = await context.supabase
      .from("certificate_requests")
      .insert({ student_id: context.userId, type: data.type, payload })
      .select()
      .single();
    if (error) {
      if (uploadedPath) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await supabaseAdmin.storage.from(BUCKET).remove([uploadedPath]);
      }
      throw safeError(error, "Could not complete the request");
    }
    return req;
  });

export const listMyCertificateRequests = createServerFn({ method: "GET" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("certificate_requests")
      .select("*")
      .eq("student_id", context.userId)
      .order("requested_at", { ascending: false });
    if (error) throw safeError(error, "Could not complete the request");
    return data ?? [];
  });

export const listAllCertificateRequests = createServerFn({ method: "GET" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role === "student") throw new Error("Unauthorized");

    const { data, error } = await context.supabase
      .from("certificate_requests")
      .select("*, student:profiles!certificate_requests_student_id_fkey(full_name, enrollment_code, computer_code, branch, year)")
      .order("requested_at", { ascending: false });
    if (error) throw safeError(error, "Could not complete the request");
    return data ?? [];
  });

export const generateCertificate = createServerFn({ method: "POST" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role !== "admin") throw new Error("Only admins can generate certificates");

    const { data: req, error: reqError } = await supabaseAdmin
      .from("certificate_requests")
      .select("*, student:profiles!certificate_requests_student_id_fkey(full_name, enrollment_code, computer_code, branch, year)")
      .eq("id", data.requestId)
      .single();
    if (reqError || !req) throw new Error("Request not found");

    const student = (req as any).student ?? {};
    const TYPE_LABELS: Record<string, string> = {
      bonafide: "Bonafide Certificate",
      rank: "Rank Certificate",
      recommendation: "Recommendation Letter",
      character: "Character Certificate",
      fee: "Fee Certificate",
    };
    const typeLabel = TYPE_LABELS[req.type] ?? "Certificate";

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const navy = rgb(0.12, 0.2, 0.38);

    page.drawRectangle({ x: 30, y: 30, width: 535, height: 782, borderColor: navy, borderWidth: 2 });
    page.drawText("IPS Academy, Indore", { x: 180, y: 770, size: 20, font: bold, color: navy });
    page.drawText("Institute of Engineering & Science", { x: 195, y: 748, size: 11, font, color: navy });
    page.drawText(typeLabel, { x: 210, y: 690, size: 18, font: bold });
    page.drawLine({ start: { x: 180, y: 682 }, end: { x: 415, y: 682 }, thickness: 1, color: navy });

    const payload = (req.payload ?? {}) as Record<string, unknown>;
    const purpose = typeof payload['purpose'] === "string" ? payload['purpose'] : "";

    const idLine = student.enrollment_code
      ? `bearing enrollment code ${student.enrollment_code}`
      : `bearing computer code ${student.computer_code ?? "-"}`;
    const middle =
      req.type === "character"
        ? [`has maintained good conduct and character during the period of study`, `at IPS Academy, Indore (branch ${student.branch ?? "-"}, Year ${student.year ?? "-"}).`]
        : req.type === "fee"
          ? [`is a student of IPS Academy, Indore (branch ${student.branch ?? "-"}, Year ${student.year ?? "-"}).`, `Fee particulars are as per the records of the Accounts Section.`]
          : [`is a bonafide student of IPS Academy, Indore, enrolled in branch`, `${student.branch ?? "-"} (Year ${student.year ?? "-"}).`];
    const body = [
      `This is to certify that ${student.full_name ?? "the student"},`,
      `${idLine},`,
      ...middle,
      ``,
      purpose ? `Purpose: ${purpose}` : "",
      ``,
      `This certificate is issued on ${new Date().toLocaleDateString("en-IN")} on`,
      `the request of the student for official use.`,
    ];
    let y = 630;
    for (const line of body) {
      if (line) page.drawText(line, { x: 80, y, size: 12, font });
      y -= 22;
    }
    page.drawText("Registrar", { x: 430, y: 120, size: 12, font: bold });
    page.drawText("IPS Academy, Indore", { x: 400, y: 104, size: 10, font });

    const pdfBytes = await pdf.save();
    const path = `certificates/${req.id}.pdf`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, pdfBytes, { contentType: "application/pdf", upsert: true });
    if (uploadError) throw new Error(uploadError.message);

    const { error: updateError } = await supabaseAdmin
      .from("certificate_requests")
      .update({ status: "completed", generated_pdf_url: path, completed_at: new Date().toISOString() })
      .eq("id", req.id);
    if (updateError) throw new Error(updateError.message);

    return { ok: true };
  });

export const rejectCertificateRequest = createServerFn({ method: "POST" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role !== "admin") throw new Error("Only admins can reject requests");

    const { error } = await context.supabase
      .from("certificate_requests")
      .update({ status: "rejected", completed_at: new Date().toISOString() })
      .eq("id", data.requestId);
    if (error) throw safeError(error, "Could not complete the request");
    return { ok: true };
  });

export const getCertificateUrl = createServerFn({ method: "GET" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: req, error } = await context.supabase
      .from("certificate_requests")
      .select("generated_pdf_url, student_id, status")
      .eq("id", data.requestId)
      .single();
    if (error || !req || !req.generated_pdf_url || req.status !== "completed") {
      throw new Error("Certificate not available");
    }

    const { data: urlData, error: urlError } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(req.generated_pdf_url, 3600);
    if (urlError || !urlData) throw new Error("Could not create download link");
    return { url: urlData.signedUrl };
  });

/** Signed link to the prescribed-format template attached to a request (owner or staff, via RLS). */
export const getCertificateTemplateUrl = createServerFn({ method: "GET" })
  .middleware([featureGuard("certificates"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // RLS: students only see their own requests, staff see all.
    const { data: req, error } = await context.supabase
      .from("certificate_requests")
      .select("payload")
      .eq("id", data.requestId)
      .single();
    const payload = (req?.payload ?? {}) as Record<string, unknown>;
    const path = payload["template_file_path"];
    if (error || typeof path !== "string" || !path.startsWith("certificates/templates/")) {
      throw new Error("No template attached to this request");
    }

    const { data: urlData, error: urlError } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (urlError || !urlData) throw safeError(urlError, "Could not create download link");
    const name = typeof payload["template_file_name"] === "string" ? (payload["template_file_name"] as string) : "template";
    return { url: urlData.signedUrl, name };
  });
