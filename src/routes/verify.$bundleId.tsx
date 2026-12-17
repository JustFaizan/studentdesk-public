import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { verifyBundle } from "@/lib/printing.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/brand-logo";
import { ShieldCheck, Loader2 } from "lucide-react";

export const Route = createFileRoute("/verify/$bundleId")({
  component: VerifyPage,
  head: () => ({
    meta: [
      { title: "Verify Print Bundle — StudentDesk" },
      { name: "description", content: "Verify the authenticity of a StudentDesk batch print bundle." },
      { property: "og:title", content: "Verify Print Bundle — StudentDesk" },
      { property: "og:description", content: "Verify the authenticity of a StudentDesk batch print bundle." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function VerifyPage() {
  const { bundleId } = Route.useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["verify-bundle", bundleId],
    queryFn: () => verifyBundle({ data: { bundleId } }),
    retry: false,
  });

  return (
    <div className="flex min-h-screen flex-col items-center bg-background p-6">
      <BrandLogo className="mb-8 mt-8 h-12 w-auto" />
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Bundle Verification
          </CardTitle>
          <CardDescription>External verification of a batch print bundle.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading && (
            <div className="flex items-center gap-2 py-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Verifying…
            </div>
          )}
          {error && (
            <p className="py-4 text-sm text-destructive">
              This bundle could not be verified. It may be invalid or tampered with.
            </p>
          )}
          {data && (
            <div className="space-y-4">
              <div className="rounded-md border border-border bg-muted/40 p-4 text-sm">
                <p className="font-medium text-foreground">Authentic bundle</p>
                <p className="mt-1 text-muted-foreground">
                  Bundle <span className="font-mono">{data.id.slice(0, 8)}…</span> · Created{" "}
                  {new Date(data.created_at).toLocaleString("en-IN")}
                </p>
                <p className="text-muted-foreground">
                  Filters: Branch {(data.filters as any)?.branch ?? "All"} · Year {(data.filters as any)?.year ?? "All"}{" "}
                  · Type {(data.filters as any)?.type ?? "All"}
                </p>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium">Included documents ({data.items.length})</p>
                <div className="space-y-2">
                  {data.items.map((item, i) => (
                    <div key={i} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                      <span>
                        {item.student} <span className="text-xs text-muted-foreground">({item.enrollment})</span>
                      </span>
                      <Badge variant="secondary" className="capitalize">
                        {item.type.replace(/_/g, " ")}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
