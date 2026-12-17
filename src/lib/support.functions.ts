import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { featureGuard } from "./feature-guard";
import { safeError } from "./safe-error";
import { safeText } from "./sanitize";

export const chatWithAssistant = createServerFn({ method: "POST" })
  .middleware([featureGuard("support"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        message: safeText(1000, 1),
        history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: safeText(2000) })).max(20).optional(),
      })
      .parse(input)
  )
  .handler(async ({ data, context }) => {
    // Google Gemini through its OpenAI-compatible endpoint.
    const apiKey = process.env["GEMINI_API_KEY"];
    if (!apiKey) throw new Error("AI helpdesk is not configured");
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    const model = process.env["GEMINI_MODEL"] || "gemini-4-hydrogen";

    const { data: faqs } = await context.supabase.from("faqs").select("question, answer, category").limit(60);
    const faqContext = (faqs ?? []).map((f) => `[${f.category}] Q: ${f.question}\nA: ${f.answer}`).join("\n\n");

    const systemPrompt = `You are StudentDesk Assistant, the helpdesk chatbot for IPS Academy, Indore.
Answer student questions about scholarships, documents, certificates, and campus procedures.
Keep answers short and helpful. If you don't know the answer or the student needs human help,
end your reply with the exact token [ESCALATE] on its own line.

Known FAQs:
${faqContext || "(no FAQs configured yet)"}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...(data.history ?? []),
          { role: "user", content: data.message },
        ],
      }),
    });

    if (!response.ok) throw new Error("Assistant is unavailable right now");
    const json = await response.json();
    const raw: string = json.choices?.[0]?.message?.content ?? "Sorry, I could not answer that.";
    const escalate = raw.includes("[ESCALATE]");
    const reply = raw.replace(/\[ESCALATE\]/g, "").trim();
    return { reply, escalate };
  });

export const createSupportTicket = createServerFn({ method: "POST" })
  .middleware([featureGuard("support"), requireSupabaseAuth])
  .validator((input: unknown) => z.object({ query: safeText(2000, 3) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: ticket, error } = await context.supabase
      .from("support_tickets")
      .insert({ student_id: context.userId, query: data.query })
      .select()
      .single();
    if (error) throw safeError(error, "Could not complete the request");
    return ticket;
  });

export const listMyTickets = createServerFn({ method: "GET" })
  .middleware([featureGuard("support"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("support_tickets")
      .select("*")
      .eq("student_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw safeError(error, "Could not complete the request");
    return data ?? [];
  });

export const listAllTickets = createServerFn({ method: "GET" })
  .middleware([featureGuard("support"), requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role === "student") throw new Error("Unauthorized");

    const { data, error } = await context.supabase
      .from("support_tickets")
      .select("*, student:profiles!support_tickets_student_id_fkey(full_name, enrollment_code, computer_code)")
      .order("created_at", { ascending: false });
    if (error) throw safeError(error, "Could not complete the request");
    return data ?? [];
  });

export const resolveTicket = createServerFn({ method: "POST" })
  .middleware([featureGuard("support"), requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ ticketId: z.string().uuid(), answer: safeText(2000, 1) }).parse(input)
  )
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .single();
    if (!profile || profile.role === "student") throw new Error("Unauthorized");

    const { error } = await context.supabase
      .from("support_tickets")
      .update({ status: "resolved", answer: data.answer, resolved_at: new Date().toISOString() })
      .eq("id", data.ticketId);
    if (error) throw safeError(error, "Could not complete the request");
    return { ok: true };
  });
