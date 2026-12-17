import { createFileRoute, redirect } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import { getProfileProofUrl, listProfileChangeRequests, reviewProfileChange } from "@/lib/profile.functions";
import { FIELD_LABELS, type EditableFieldKey } from "@/lib/profile-fields";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CheckCircle, FileSearch, Inbox, Loader2, Paperclip, XCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/profile-requests")({
  beforeLoad: async ({ context }) => {
    const profile = await context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    });
    const staff = ["admin", "faculty"].some((r) => profile.role === r || profile.roles.includes(r as never));
    if (!staff) throw redirect({ to: "/dashboard" });
  },
  component: ProfileRequestsPage,
  head: () => ({
    meta: [
      { title: "Profile Approvals — StudentDesk" },
      { name: "description", content: "Review student profile change requests." },
      { property: "og:title", content: "Profile Approvals — StudentDesk" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function ProfileRequestsPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Profile Approvals</h1>
          <p className="text-muted-foreground">
            Students edited details that their proof document does not show (or uploaded a PDF). Check the proof, then approve or reject.
          </p>
        </div>
        <Tabs defaultValue="pending">
          <TabsList>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="reviewed">Reviewed</TabsTrigger>
          </TabsList>
          <TabsContent value="pending" className="mt-4">
            <RequestList scope="pending" />
          </TabsContent>
          <TabsContent value="reviewed" className="mt-4">
            <RequestList scope="reviewed" />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

function show(v: unknown) {
  return v === null || v === undefined || v === "" ? "—" : String(v);
}

function RequestList({ scope }: { scope: "pending" | "reviewed" }) {
  const queryClient = useQueryClient();
  const list = useServerFn(listProfileChangeRequests);
  const review = useServerFn(reviewProfileChange);
  const fetchProofUrl = useServerFn(getProfileProofUrl);
  const { data: rows } = useSuspenseQuery({ queryKey: ["profile-requests", scope], queryFn: () => list({ data: { scope } }) });
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const openProof = async (id: string) => {
    setBusy(`proof:${id}`);
    try {
      const { url } = await fetchProofUrl({ data: { requestId: id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Could not open the document");
    } finally {
      setBusy(null);
    }
  };

  const decide = async (id: string, decision: "approve" | "reject") => {
    const text = (remarks[id] ?? "").trim();
    if (decision === "reject" && !text) {
      toast.error("Please give a reason for rejecting");
      return;
    }
    setBusy(`${decision}:${id}`);
    try {
      await review({ data: { requestId: id, decision, ...(text ? { remarks: text } : {}) } });
      toast.success(decision === "approve" ? "Approved — profile updated" : "Request rejected");
      await queryClient.invalidateQueries({ queryKey: ["profile-requests"] });
    } catch (err: any) {
      toast.error(err.message ?? "Action failed");
    } finally {
      setBusy(null);
    }
  };

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <Inbox className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">{scope === "pending" ? "Nothing waiting for review." : "No reviewed requests yet."}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {rows.map((r: any) => {
        const changes = (r.requested_changes ?? {}) as Record<string, unknown>;
        const before = (r.previous_values ?? {}) as Record<string, unknown>;
        const matches = (r.ocr_matches ?? {}) as Record<string, boolean>;
        return (
          <Card key={r.id}>
            <CardContent className="space-y-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {r.student?.full_name ?? "Unknown"}{" "}
                    <span className="text-xs text-muted-foreground">({r.student?.enrollment_code ?? r.student?.computer_code})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {r.student?.branch} · Year {r.student?.year} · submitted {new Date(r.created_at).toLocaleString("en-IN")} · proof:{" "}
                    {String(r.proof_type).replace(/_/g, " ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {scope === "reviewed" && (
                    <Badge variant={r.status === "approved" ? "default" : "destructive"} className="capitalize">
                      {r.status}
                    </Badge>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => openProof(r.id)} disabled={busy === `proof:${r.id}`}>
                    {busy === `proof:${r.id}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />}
                    View proof
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Field</th>
                      <th className="px-3 py-2">Current</th>
                      <th className="px-3 py-2">Requested</th>
                      <th className="px-3 py-2">Found on proof</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(changes).map((key) => (
                      <tr key={key} className="border-t align-top">
                        <td className="px-3 py-2 font-medium">{FIELD_LABELS[key as EditableFieldKey] ?? key}</td>
                        <td className="px-3 py-2 text-muted-foreground">{show(before[key])}</td>
                        <td className="px-3 py-2">{show(changes[key])}</td>
                        <td className="px-3 py-2">
                          {matches[key] ? <Badge>matches</Badge> : <Badge variant="secondary">not found</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {r.ocr_raw_text ? (
                <details className="text-sm">
                  <summary className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                    <FileSearch className="h-4 w-4" /> Text read from the proof (OCR)
                  </summary>
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{r.ocr_raw_text}</pre>
                </details>
              ) : (
                <p className="text-xs text-muted-foreground">No text could be read automatically — check the document yourself.</p>
              )}

              {scope === "pending" ? (
                <div className="space-y-3">
                  <Textarea
                    placeholder="Remarks (required when rejecting)"
                    maxLength={500}
                    value={remarks[r.id] ?? ""}
                    onChange={(e) => setRemarks((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy !== null} onClick={() => decide(r.id, "approve")}>
                      {busy === `approve:${r.id}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-1 h-4 w-4" />}
                      Approve &amp; update profile
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => decide(r.id, "reject")}>
                      {busy === `reject:${r.id}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <XCircle className="mr-1 h-4 w-4" />}
                      Reject
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {r.reviewer?.full_name ? `Reviewed by ${r.reviewer.full_name}` : "Reviewed"}
                  {r.reviewed_at ? ` on ${new Date(r.reviewed_at).toLocaleDateString("en-IN")}` : ""}
                  {r.reviewer_remarks ? ` — ${r.reviewer_remarks}` : ""}
                </p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
