import { createFileRoute, redirect } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getCurrentProfile } from "@/lib/auth.functions";
import { AppShell } from "@/components/app-shell";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async ({ context }) => {
    const profile = await context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    });
    if (profile.role !== "admin" && !profile.roles.includes("admin")) {
      throw redirect({ to: "/dashboard" });
    }
  },
  component: AdminPage,
  head: () => ({
    meta: [
      { title: "Admin — StudentDesk" },
      { name: "description", content: "Administration panel for StudentDesk." },
      { property: "og:title", content: "Admin — StudentDesk" },
      { property: "og:description", content: "Administration panel for StudentDesk." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function AdminPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({
    queryKey: ["profile"],
    queryFn: () => fetchProfile(),
  });

  return (
    <AppShell profile={profile}>
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Admin Panel</h1>
        <p className="text-muted-foreground">User and system management coming soon.</p>
      </div>
    </AppShell>
  );
}
