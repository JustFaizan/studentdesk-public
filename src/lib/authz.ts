import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export type Role = Database["public"]["Enums"]["app_role"];

/** Resolve the acting user's role from the verified session (never from client input). */
export async function getActor(supabase: SupabaseClient<Database>, userId: string) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, branch")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) throw new Error("Unauthorized");
  return profile;
}

export async function requireRole(supabase: SupabaseClient<Database>, userId: string, roles: Role[]) {
  const actor = await getActor(supabase, userId);
  if (!roles.includes(actor.role)) throw new Error("Unauthorized");
  return actor;
}
