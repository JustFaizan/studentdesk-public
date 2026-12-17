import { createFileRoute, redirect } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import { createPrintBundle, listPrintBundles, getBundlePdfUrl } from "@/lib/printing.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Printer, Download, Loader2, PackageOpen } from "lucide-react";

export const Route = createFileRoute("/_authenticated/printing")({
  beforeLoad: async ({ context }) => {
    const profile = await context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    });
    if (profile.role !== "admin" && !profile.roles.includes("admin")) {
      throw redirect({ to: "/dashboard" });
    }
    return { profile };
  },
  component: PrintingPage,
  head: () => ({
    meta: [
      { title: "Batch Printing — StudentDesk" },
      { name: "description", content: "Generate combined, QR-verifiable print bundles of student documents." },
      { property: "og:title", content: "Batch Printing — StudentDesk" },
      { property: "og:description", content: "Generate combined, QR-verifiable print bundles of student documents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function PrintingPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Batch Printing</h1>
          <p className="text-muted-foreground">
            Merge student documents into a single PDF with a QR-verifiable cover page.
          </p>
        </div>
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          <BundleForm />
          <BundleList />
        </div>
      </div>
    </AppShell>
  );
}

function BundleForm() {
  const queryClient = useQueryClient();
  const create = useServerFn(createPrintBundle);
  const [branch, setBranch] = useState("");
  const [year, setYear] = useState<string>("");
  const [type, setType] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await create({
        data: {
          branch: branch || undefined,
          year: year ? Number(year) : undefined,
          type: type || undefined,
        },
      });
      toast.success(`Bundle created — ${result.included} of ${result.matched} documents merged`);
      if (result.skipped.length > 0) toast.warning(`Skipped: ${result.skipped.slice(0, 3).join("; ")}${result.skipped.length > 3 ? "…" : ""}`);
      queryClient.invalidateQueries({ queryKey: ["print-bundles"] });
    } catch (err: any) {
      toast.error(err.message ?? "Could not create bundle");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>New bundle</CardTitle>
        <CardDescription>Only PDF documents are merged; images are skipped.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="f-branch">Branch</Label>
            <Input id="f-branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="f-year">Year</Label>
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger id="f-year">
                <SelectValue placeholder="All years" />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3, 4].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    Year {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="f-type">Document type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="f-type">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="marksheet">Marksheet</SelectItem>
                <SelectItem value="id_proof">ID Proof</SelectItem>
                <SelectItem value="income_certificate">Income Certificate</SelectItem>
                <SelectItem value="caste_certificate">Caste Certificate</SelectItem>
                <SelectItem value="bonafide">Bonafide</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
            Generate bundle
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BundleList() {
  const fetchBundles = useServerFn(listPrintBundles);
  const fetchUrl = useServerFn(getBundlePdfUrl);
  const { data: bundles } = useSuspenseQuery({ queryKey: ["print-bundles"], queryFn: () => fetchBundles() });
  const [busyId, setBusyId] = useState<string | null>(null);

  const download = async (id: string) => {
    setBusyId(id);
    try {
      const { url } = await fetchUrl({ data: { bundleId: id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Download failed");
    } finally {
      setBusyId(null);
    }
  };

  if (bundles.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <PackageOpen className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No bundles yet. Create one with the form.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {bundles.map((b: any) => (
        <Card key={b.id}>
          <CardContent className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="font-mono text-sm font-medium">{b.id.slice(0, 8)}…</p>
              <p className="text-xs text-muted-foreground">
                {new Date(b.created_at).toLocaleString("en-IN")} · Branch: {b.filters?.branch ?? "All"} · Year:{" "}
                {b.filters?.year ?? "All"} · Type: {b.filters?.type ?? "All"}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => download(b.id)} disabled={busyId === b.id || !b.pdf_url}>
              {busyId === b.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
              PDF
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
