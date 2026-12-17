import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

const BUCKET = "documents";

const BundleInput = z.object({
  branch: safeText(60).optional(),
  year: z.number().int().min(1).max(4).optional(),
  type: z
    .enum([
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
      "death_certificate",
      "bonafide",
      "other",
    ])
    .optional(),
});

async function requireAdmin(supabase: any, userId: string) {
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).single();
  if (!profile || profile.role !== "admin") throw new Error("Admins only");
}

export const createPrintBundle = createServerFn({ method: "POST" })
  .middleware([featureGuard("printing"), requireSupabaseAuth])
  .validator((input: unknown) => BundleInput.parse(input))
  .handler(async ({ data, context }) => {
    const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
    const QRCode = await import("qrcode");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");

    await requireAdmin(context.supabase, context.userId);

    // Find matching documents — branch/year filtering is done by PostgreSQL (inner join), not in Node.
    let query = supabaseAdmin
      .from("documents")
      .select("id, type, file_path, student_id, student:profiles!documents_student_id_fkey!inner(full_name, enrollment_code, computer_code, branch, year)");
    if (data.type) query = query.eq("type", data.type);
    if (data.branch) query = query.eq("student.branch", data.branch);
    if (data.year) query = query.eq("student.year", data.year);
    const { data: docs, error } = await query;
    if (error) throw safeError(error, "Could not build the bundle");

    const rows = (docs ?? []) as any[];
    if (rows.length === 0) throw new Error("No documents match these filters");

    // Create the bundle record first to get its id for the QR link
    const { data: bundle, error: bundleError } = await supabaseAdmin
      .from("print_bundles")
      .insert({ filters: data, created_by: context.userId })
      .select()
      .single();
    if (bundleError || !bundle) throw safeError(bundleError, "Could not create bundle");

    // QR target: PUBLIC_SITE_URL (set it on Vercel) or the origin the admin is browsing from.
    const configured = process.env["PUBLIC_SITE_URL"]?.replace(/\/+$/, "");
    const origin = configured || new URL(getRequest().url).origin;
    const verifyUrl = `${origin}/verify/${bundle.id}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 300, margin: 1 });

    const merged = await PDFDocument.create();
    const font = await merged.embedFont(StandardFonts.Helvetica);
    const bold = await merged.embedFont(StandardFonts.HelveticaBold);
    const navy = rgb(0.12, 0.2, 0.38);

    // Cover page (filled in after the documents are merged, so the counts and contents are accurate)
    const cover = merged.addPage([595, 842]);

    rows.sort((x, y) => String(x.student?.full_name ?? "").localeCompare(String(y.student?.full_name ?? "")));

    // Merge every uploaded document: PDFs page-for-page, PNG/JPEG images as one A4 page each.
    const included: any[] = [];
    const skipped: string[] = [];
    const items: { bundle_id: string; document_id: string }[] = [];
    for (const row of rows) {
      const label = `${row.student?.full_name ?? "?"} - ${row.type}`;
      const lower = String(row.file_path).toLowerCase();
      const { data: fileData, error: dlError } = await supabaseAdmin.storage.from(BUCKET).download(row.file_path);
      if (dlError || !fileData) {
        console.error("[printing] download failed", row.file_path, dlError);
        skipped.push(`${label} (file missing in storage)`);
        continue;
      }
      const bytes = new Uint8Array(await fileData.arrayBuffer());
      try {
        if (lower.endsWith(".pdf")) {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const pages = await merged.copyPages(src, src.getPageIndices());
          pages.forEach((pg) => merged.addPage(pg));
        } else if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
          const img = lower.endsWith(".png") ? await merged.embedPng(bytes) : await merged.embedJpg(bytes);
          const page = merged.addPage([595, 842]);
          const margin = 36;
          const caption = 24;
          const scale = Math.min((595 - margin * 2) / img.width, (842 - margin * 2 - caption) / img.height, 1.5);
          const w = img.width * scale;
          const h = img.height * scale;
          page.drawText(label, { x: margin, y: 842 - margin + 8, size: 9, font, color: navy });
          page.drawImage(img, { x: (595 - w) / 2, y: 842 - margin - caption - h, width: w, height: h });
        } else {
          skipped.push(`${label} (unsupported file type)`);
          continue;
        }
        items.push({ bundle_id: bundle.id, document_id: row.id });
        included.push(row);
      } catch (err) {
        console.error("[printing] could not read document", row.file_path, err);
        skipped.push(`${label} (unreadable file)`);
      }
    }

    if (included.length === 0) {
      // Never hand back a bundle that is only a cover page.
      await supabaseAdmin.from("print_bundles").delete().eq("id", bundle.id);
      throw new Error(
        `None of the ${rows.length} matching documents could be added to the bundle. ${skipped.slice(0, 3).join("; ")}`,
      );
    }

    // Now draw the cover
    cover.drawText("StudentDesk — Batch Print Bundle", { x: 90, y: 780, size: 20, font: bold, color: navy });
    cover.drawText(`Bundle ID: ${bundle.id}`, { x: 90, y: 748, size: 10, font });
    cover.drawText(`Created: ${new Date().toLocaleString("en-IN")}`, { x: 90, y: 732, size: 10, font });
    const filterLines = [
      `Branch: ${data.branch ?? "All"}`,
      `Year: ${data.year ?? "All"}`,
      `Document type: ${data.type ?? "All"}`,
      `Documents included: ${included.length}${skipped.length ? ` (${skipped.length} skipped)` : ""}`,
    ];
    let fy = 700;
    for (const l of filterLines) {
      cover.drawText(l, { x: 90, y: fy, size: 12, font });
      fy -= 20;
    }
    cover.drawText("Scan to verify this bundle:", { x: 90, y: fy - 10, size: 11, font: bold });
    const qrImage = await merged.embedPng(qrDataUrl);
    cover.drawImage(qrImage, { x: 90, y: fy - 190, width: 160, height: 160 });
    cover.drawText(verifyUrl, { x: 90, y: fy - 205, size: 7, font });

    cover.drawText("Contents:", { x: 300, y: fy - 10, size: 11, font: bold });
    let ty = fy - 30;
    included.slice(0, 40).forEach((r) => {
      cover.drawText(`• ${r.student?.full_name ?? "?"} (${r.student?.enrollment_code ?? "?"}) — ${r.type}`, {
        x: 300,
        y: ty,
        size: 9,
        font,
      });
      ty -= 14;
    });
    if (included.length > 40) cover.drawText(`… and ${included.length - 40} more`, { x: 300, y: ty, size: 9, font });

    if (items.length > 0) {
      const { error: itemsError } = await supabaseAdmin.from("print_bundle_items").insert(items);
      if (itemsError) throw safeError(itemsError, "Could not build the bundle");
    }

    const pdfBytes = await merged.save();
    const path = `bundles/${bundle.id}.pdf`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, pdfBytes, { contentType: "application/pdf", upsert: true });
    if (uploadError) throw safeError(uploadError, "Could not store the bundle");

    await supabaseAdmin
      .from("print_bundles")
      .update({ pdf_url: path, cover_qr_url: verifyUrl })
      .eq("id", bundle.id);

    return { id: bundle.id, included: included.length, matched: rows.length, skipped };
  });

export const listPrintBundles = createServerFn({ method: "GET" })
  .middleware([featureGuard("printing"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("print_bundles")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw safeError(error, "Could not load bundles");
    return data ?? [];
  });

export const getBundlePdfUrl = createServerFn({ method: "GET" })
  .middleware([featureGuard("printing"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ bundleId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await requireAdmin(context.supabase, context.userId);

    const { data: bundle } = await context.supabase
      .from("print_bundles")
      .select("pdf_url")
      .eq("id", data.bundleId)
      .single();
    if (!bundle?.pdf_url) throw new Error("Bundle PDF not available");

    const { data: urlData, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(bundle.pdf_url, 3600);
    if (error || !urlData) throw new Error("Could not create download link");
    return { url: urlData.signedUrl };
  });

// Public — no auth — used by the QR verification page.
// Returns ONLY: bundle id, timestamp, verification status, student name, enrollment number, document category.
// (No DOB, caste, phone, e-mail, file paths or download links.)
export const verifyBundle = createServerFn({ method: "GET" })
  .middleware([featureGuard("printing")])
  .validator((input: unknown) => z.object({ bundleId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: bundle, error } = await supabaseAdmin
      .from("print_bundles")
      .select("id, filters, created_at")
      .eq("id", data.bundleId)
      .maybeSingle();
    if (error || !bundle) throw new Error("Bundle not found");

    const { data: items } = await supabaseAdmin
      .from("print_bundle_items")
      .select("documents(type, student:profiles!documents_student_id_fkey(full_name, enrollment_code, computer_code))")
      .eq("bundle_id", data.bundleId);

    return {
      id: bundle.id,
      status: "verified" as const,
      filters: bundle.filters,
      created_at: bundle.created_at,
      items: (items ?? []).map((i) => {
        const doc = Array.isArray(i.documents) ? i.documents[0] : i.documents;
        const stu = doc ? (Array.isArray(doc.student) ? doc.student[0] : doc.student) : null;
        return {
          student: stu?.full_name ?? "Unknown",
          enrollment: stu?.enrollment_code ?? stu?.computer_code ?? "-",
          type: doc?.type ?? "document",
        };
      }),
    };
  });
