import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getCurrentProfile } from "@/lib/auth.functions";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context, location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      throw redirect({ to: "/auth" });
    }

    // Mandatory password-change guard. Until the default (date-of-birth) password has been replaced,
    // /change-password is the only reachable page. The server middleware enforces the same rule with
    // HTTP 403 on every other API, so this redirect is UX, not the security boundary.
    let profile;
    try {
      profile = await context.queryClient.fetchQuery({
        queryKey: ["profile"],
        queryFn: () => getCurrentProfile(),
        staleTime: 10_000,
      });
    } catch {
      throw redirect({ to: "/auth" });
    }
    if (profile.must_change_password === true && location.pathname !== "/change-password") {
      throw redirect({ to: "/change-password", replace: true });
    }
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return <Outlet />;
}
