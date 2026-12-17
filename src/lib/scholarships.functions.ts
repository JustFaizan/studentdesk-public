import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

const CreateApplicationInput = z.object({
  nspDetails: z
    .object({
      nsp_id: safeText(60, 1),
      scheme: safeText(120, 1),
      amount: z.number().min(0).max(10_000_000),
    })
    .strict(),
  documentIds: z.array(z.string().uuid()).max(10).optional(),
});

const ReviewApplicationInput = z.object({
  applicationId: z.string().uuid(),
  status: z.enum(["coordinator_approved", "coordinator_rejected", "admin_approved", "admin_rejected"]),
  remarks: safeText(1000).optional(),
});

// Statuses each reviewer is allowed to act on (kept in sync with the RLS policies).
const FACULTY_QUEUE = ["submitted", "pending"];
const ADMIN_QUEUE = ["coordinator_approved", "under_review"];

export const createScholarshipApplication = createServerFn({ method: "POST" })
  .middleware([featureGuard("scholarships"), requireSupabaseAuth])
  .validator((input: unknown) => CreateApplicationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();

    if (profileError || !profile || profile.role !== "student") {
      throw new Error("Only students can apply for scholarships");
    }

    const documentIds = [...new Set(data.documentIds ?? [])];
    if (documentIds.length > 0) {
      const { data: owned, error: ownError } = await context.supabase
        .from("documents")
        .select("id")
        .eq("student_id", context.userId)
        .in("id", documentIds);
      if (ownError) throw safeError(ownError, "Could not submit the application");
      if ((owned?.length ?? 0) !== documentIds.length) throw new Error("One or more documents are invalid");
    }

    const { data: application, error } = await context.supabase
      .from("scholarship_applications")
      .insert({ student_id: context.userId, nsp_details: data.nspDetails, status: "submitted" })
      .select()
      .single();
    if (error || !application) throw safeError(error, "Could not submit the application");

    if (documentIds.length > 0) {
      const { error: linkError } = await context.supabase
        .from("scholarship_application_documents")
        .insert(documentIds.map((document_id) => ({ application_id: application.id, document_id })));
      if (linkError) throw safeError(linkError, "Could not attach the documents");
    }
    return application;
  });

export const listMyScholarshipApplications = createServerFn({ method: "GET" })
  .middleware([featureGuard("scholarships"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: applications, error } = await context.supabase
      .from("scholarship_applications")
      .select("*")
      .eq("student_id", context.userId)
      .order("created_at", { ascending: false });

    if (error) throw safeError(error, "Could not load applications");
    return applications ?? [];
  });

export const listPendingScholarshipApplications = createServerFn({ method: "GET" })
  .middleware([featureGuard("scholarships"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("role, branch")
      .eq("id", context.userId)
      .single();

    if (profileError || !profile) throw new Error("Unauthorized");
    if (profile.role !== "faculty" && profile.role !== "admin") throw new Error("Unauthorized");

    const queue = profile.role === "faculty" ? FACULTY_QUEUE : ADMIN_QUEUE;
    const { data: applications, error } = await context.supabase
      .from("scholarship_applications")
      .select(`
        *,
        student:profiles!scholarship_applications_student_id_fkey(full_name, enrollment_code, computer_code, branch, year)
      `)
      .in("status", queue)
      .order("created_at", { ascending: false });

    if (error) throw safeError(error, "Could not load applications");
    return applications ?? [];
  });

export const reviewScholarshipApplication = createServerFn({ method: "POST" })
  .middleware([featureGuard("scholarships"), requireSupabaseAuth])
  .validator((input: unknown) => ReviewApplicationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();

    if (profileError || !profile) throw new Error("Unauthorized");

    const isCoordinatorAction = data.status.startsWith("coordinator_");
    const isAdminAction = data.status.startsWith("admin_");

    if ((isCoordinatorAction && profile.role !== "faculty") || (isAdminAction && profile.role !== "admin")) {
      throw new Error("Unauthorized to perform this review action");
    }

    const update: {
      status: string;
      coordinator_remarks?: string | null;
      admin_remarks?: string | null;
    } = { status: data.status };
    if (isCoordinatorAction) update.coordinator_remarks = data.remarks ?? null;
    if (isAdminAction) update.admin_remarks = data.remarks ?? null;

    const { data: application, error } = await context.supabase
      .from("scholarship_applications")
      .update(update)
      .eq("id", data.applicationId)
      .in("status", isCoordinatorAction ? FACULTY_QUEUE : ADMIN_QUEUE)
      .select()
      .maybeSingle();

    if (error) throw safeError(error, "Could not save the review");
    if (!application) throw new Error("This application is no longer awaiting your review");
    return application;
  });
