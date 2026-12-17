import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "StudentDesk — Unified Student & College Administration" },
      { name: "description", content: "StudentDesk is a unified web portal for student and college administration at IPS Academy." },
      { property: "og:title", content: "StudentDesk — Unified Student & College Administration" },
      { property: "og:description", content: "StudentDesk is a unified web portal for student and college administration at IPS Academy." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Index() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    supabase.auth.getUser().then(({ data, error }) => {
      if (!error && data.user) {
        router.navigate({ to: "/dashboard", replace: true });
      } else {
        router.navigate({ to: "/auth", replace: true });
      }
      setChecking(false);
    });
  }, [router]);

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return null;
}
