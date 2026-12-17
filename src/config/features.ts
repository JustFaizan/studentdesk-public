/**
 * Central feature registry. Navigation (app-shell) and server-side guards (feature-guard.ts)
 * both read from here, so a feature can be switched off in ONE place:
 *   - set `enabled: false` below, or
 *   - set DISABLED_FEATURES="nodues,printing" (server) and VITE_DISABLED_FEATURES="nodues,printing" (client build).
 * Order = sidebar order.
 */
export type Role = "student" | "faculty" | "admin";

export interface FeatureConfig {
  id: string;
  name: string;
  enabled: boolean;
  route: string;
  roles: readonly Role[];
  /** lucide icon name, resolved in app-shell */
  icon: string;
}

const ALL: readonly Role[] = ["student", "faculty", "admin"];

export const FEATURES = {
  profile: { id: "profile", name: "My Profile", enabled: true, route: "/profile", roles: ALL, icon: "User" },
  profileApprovals: { id: "profileApprovals", name: "Profile Approvals", enabled: true, route: "/profile-requests", roles: ["admin", "faculty"], icon: "UserCheck" },
  scholarships: { id: "scholarships", name: "Scholarships", enabled: true, route: "/scholarships", roles: ALL, icon: "GraduationCap" },
  documents: { id: "documents", name: "Documents", enabled: true, route: "/documents", roles: ALL, icon: "FileText" },
  certificates: { id: "certificates", name: "Certificates", enabled: true, route: "/certificates", roles: ALL, icon: "FileText" },
  nodues: { id: "nodues", name: "No Dues", enabled: true, route: "/nodues", roles: ALL, icon: "ClipboardCheck" },
  printing: { id: "printing", name: "Batch Printing", enabled: true, route: "/printing", roles: ["admin"], icon: "Printer" },
  support: { id: "support", name: "Support", enabled: true, route: "/support", roles: ALL, icon: "MessageSquare" },
  calendar: { id: "calendar", name: "Calendar", enabled: true, route: "/calendar", roles: ALL, icon: "CalendarDays" },
} as const satisfies Record<string, FeatureConfig>;

export type FeatureId = keyof typeof FEATURES;

function envDisabled(): string[] {
  const raw =
    (typeof import.meta !== "undefined" ? (import.meta.env?.["VITE_DISABLED_FEATURES"] as string | undefined) : undefined) ??
    (typeof process !== "undefined" ? process.env?.["DISABLED_FEATURES"] : undefined) ??
    "";
  return raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function isFeatureEnabled(id: FeatureId): boolean {
  return FEATURES[id].enabled && !envDisabled().includes(id);
}

export function enabledFeatures(): FeatureConfig[] {
  return (Object.keys(FEATURES) as FeatureId[]).filter(isFeatureEnabled).map((id) => FEATURES[id]);
}
