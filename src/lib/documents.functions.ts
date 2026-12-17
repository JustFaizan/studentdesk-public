import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

const BUCKET = "documents";
const MAX_BYTES = 10 * 1024 * 1024;
const DOC_TYPES = [
  "marksheet_10th",
  "marksheet_12th",
  "marksheet_previous_sem",
  "marksheet",
  "income_certificate",
  "caste_certificate",
  "fee_receipt",
  "admission_slip",
  "bank_passbook",
  "id_proof",
  "passport_photo",
  "bonafide",
  "other",
] as const;

const ListFilter = z
  .object({
    branch: safeText(60).optional(),
    year: z.number().int().min(1).max(4).optional(),
    type: z.enum(DOC_TYPES).optional(),
  })
  .optional();

/** Detect the real file type from magic bytes — never trust the browser MIME type or extension. */
function sniff(bytes: Uint8Array): { mime: string; ext: string } | null {
  const b = bytes;
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) {
    return { mime: "application/pdf", ext: "pdf" };
  }
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  return null;
}

export const uploadDocument = createServerFn({ method: "POST" })
  .middleware([featureGuard("documents"), requireSupabaseAuth])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Invalid upload");
    const file = input.get("file");
    if (!(file instanceof File)) throw new Error("No file provided");
    if (file.size === 0) throw new Error("The file is empty");
    if (file.size > MAX_BYTES) throw new Error("File too large (max 10 MB)");
    const type = z.enum(DOC_TYPES).parse(String(input.get("type") ?? "other"));
    return { file, type };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { file, type } = data;

    const buffer = new Uint8Array(await file.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) throw new Error("File too large (max 10 MB)");
    const detected = sniff(buffer);
    if (!detected) throw new Error("Only PDF, PNG and JPEG files are allowed");

    // Strip path separators / traversal / odd characters, then force the verified extension.
    const base = file.name
      .replace(/\.\.+/g, ".")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^[._]+/, "")
      .replace(/\.[^.]*$/, "")
      .slice(0, 80) || "file";
    const safeName = `${base}.${detected.ext}`;
    const path = `${context.userId}/${crypto.randomUUID()}-${safeName}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: detected.mime });
    if (uploadError) throw safeError(uploadError, "Could not upload the file");

    const { data: doc, error } = await context.supabase
      .from("documents")
      .insert({ student_id: context.userId, type, file_path: path, uploaded_by: context.userId })
      .select()
      .single();
    if (error) {
      await supabaseAdmin.storage.from(BUCKET).remove([path]);
      throw safeError(error, "Could not save the document");
    }
    return doc;
  });

export const listMyDocuments = createServerFn({ method: "GET" })
  .middleware([featureGuard("documents"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("documents")
      .select("*")
      .eq("student_id", context.userId)
      .order("uploaded_at", { ascending: false });
    if (error) throw safeError(error, "Could not load documents");
    return data ?? [];
  });

export const listDocuments = createServerFn({ method: "GET" })
  .middleware([featureGuard("documents"), requireSupabaseAuth])
  .validator((input: unknown) => ListFilter.parse(input))
  .handler(async ({ data: filter, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role === "student") throw new Error("Unauthorized");

    // Filtering happens in PostgreSQL via an inner join on the owning student's profile.
    let query = context.supabase
      .from("documents")
      .select("*, student:profiles!documents_student_id_fkey!inner(full_name, enrollment_code, computer_code, branch, year)");
    if (filter?.type) query = query.eq("type", filter.type);
    if (filter?.branch) query = query.eq("student.branch", filter.branch);
    if (filter?.year) query = query.eq("student.year", filter.year);

    const { data, error } = await query.order("uploaded_at", { ascending: false });
    if (error) throw safeError(error, "Could not load documents");
    return data ?? [];
  });

export const deleteDocument = createServerFn({ method: "POST" })
  .middleware([featureGuard("documents"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: doc, error: fetchError } = await context.supabase
      .from("documents")
      .select("id, student_id, file_path")
      .eq("id", data.id)
      .single();
    if (fetchError || !doc) throw new Error("Document not found");
    if (doc.student_id !== context.userId) throw new Error("Unauthorized");

    const { error } = await context.supabase.from("documents").delete().eq("id", data.id);
    if (error) throw safeError(error, "Could not delete the document");
    await supabaseAdmin.storage.from(BUCKET).remove([doc.file_path]);
    return { ok: true };
  });

export const getDocumentUrl = createServerFn({ method: "GET" })
  .middleware([featureGuard("documents"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // RLS guarantees the caller can only see their own documents (or any, for staff).
    const { data: doc, error } = await context.supabase
      .from("documents")
      .select("file_path")
      .eq("id", data.id)
      .single();
    if (error || !doc) throw new Error("Document not found");

    const { data: urlData, error: urlError } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(doc.file_path, 3600);
    if (urlError || !urlData) throw safeError(urlError, "Could not create download link");
    return { url: urlData.signedUrl };
  });
