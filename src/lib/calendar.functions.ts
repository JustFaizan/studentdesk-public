import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

export const listCalendarEvents = createServerFn({ method: "GET" })
  .middleware([featureGuard("calendar"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("calendar_events")
      .select("*")
      .order("event_date", { ascending: true });
    if (error) throw safeError(error, "Could not complete the request");
    return data ?? [];
  });

export const addCalendarEvent = createServerFn({ method: "POST" })
  .middleware([featureGuard("calendar"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        title: safeText(200, 2),
        eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.enum(["scholarship", "exam", "fee", "holiday", "general"]).default("general"),
      })
      .parse(input)
  )
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role !== "admin") throw new Error("Only admins can add events");

    const { data: event, error } = await context.supabase
      .from("calendar_events")
      .insert({ title: data.title, event_date: data.eventDate, category: data.category, created_by: context.userId })
      .select()
      .single();
    if (error) throw safeError(error, "Could not complete the request");
    return event;
  });

export const deleteCalendarEvent = createServerFn({ method: "POST" })
  .middleware([featureGuard("calendar"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role !== "admin") throw new Error("Only admins can delete events");

    const { error } = await context.supabase.from("calendar_events").delete().eq("id", data.id);
    if (error) throw safeError(error, "Could not complete the request");
    return { ok: true };
  });
