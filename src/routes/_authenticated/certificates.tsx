import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import {
  requestCertificate,
  listMyCertificateRequests,
  listAllCertificateRequests,
  generateCertificate,
  rejectCertificateRequest,
  getCertificateUrl,
  getCertificateTemplateUrl,
} from "@/lib/certificates.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Award, Download, Loader2, Send, CheckCircle, XCircle, Inbox, Paperclip } from "lucide-react";

export const Route = createFileRoute("/_authenticated/certificates")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    }),
  component: CertificatesPage,
  head: () => ({
    meta: [
      { title: "Certificate Requests — StudentDesk" },
      { name: "description", content: "Request bonafide, rank, and recommendation certificates." },
      { property: "og:title", content: "Certificate Requests — StudentDesk" },
      { property: "og:description", content: "Request bonafide, rank, and recommendation certificates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const TYPE_LABELS: Record<string, string> = {
  bonafide: "Bonafide Certificate",
  rank: "Rank Certificate",
  recommendation: "Recommendation Letter",
  character: "Character Certificate",
  fee: "Fee Certificate",
  study: "Study Certificate",
  no_dues: "No Dues Certificate",
  transfer: "Transfer Certificate",
  migration: "Migration Certificate",
  medium_of_instruction: "Medium of Instruction Certificate",
  attendance: "Attendance Certificate",
  marksheet_attestation: "Marksheet Attestation Request",
  provisional: "Provisional Certificate",
};

const STATUS_VARIANTS: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  in_progress: "outline",
  completed: "default",
  rejected: "destructive",
};

function CertificatesPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const isStudent = profile.role === "student" || profile.roles.includes("student");
  const isAdmin = profile.role === "admin" || profile.roles.includes("admin");
  const isStaff = isAdmin || profile.role === "faculty" || profile.roles.includes("faculty");

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Certificate Requests</h1>
          <p className="text-muted-foreground">
            {isStudent
              ? "Request official certificates and download them once issued."
              : "Review certificate requests and issue generated PDFs."}
          </p>
        </div>
        {isStudent && (
          <Tabs defaultValue="mine">
            <TabsList>
              <TabsTrigger value="mine">My Requests</TabsTrigger>
              <TabsTrigger value="new">New Request</TabsTrigger>
            </TabsList>
            <TabsContent value="mine" className="mt-4">
              <MyRequests />
            </TabsContent>
            <TabsContent value="new" className="mt-4">
              <RequestForm />
            </TabsContent>
          </Tabs>
        )}
        {isStaff && (
          <Tabs defaultValue="pending">
            <TabsList>
              <TabsTrigger value="pending">All Requests</TabsTrigger>
            </TabsList>
            <TabsContent value="pending" className="mt-4">
              <AdminRequests canIssue={isAdmin} />
            </TabsContent>
          </Tabs>
        )}
      </div>
    </AppShell>
  );
}

const TEMPLATE_ACCEPT = ".pdf,.png,.jpg,.jpeg,.doc,.docx,application/pdf,image/png,image/jpeg,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;

/** Link/button that opens the prescribed-format template attached to a request (signed URL, 1 hour). */
function TemplateLink({ request }: { request: { id: string; payload?: Record<string, unknown> | null } }) {
  const fetchTemplateUrl = useServerFn(getCertificateTemplateUrl);
  const [busy, setBusy] = useState(false);
  const path = request.payload?.["template_file_path"];
  if (typeof path !== "string" || !path) return null;
  const name = typeof request.payload?.["template_file_name"] === "string" ? (request.payload["template_file_name"] as string) : "Format template";

  const open = async () => {
    setBusy(true);
    try {
      const { url } = await fetchTemplateUrl({ data: { requestId: request.id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Could not open the template");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button type="button" variant="link" size="sm" className="h-auto gap-1 p-0 text-xs" onClick={open} disabled={busy}>
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Paperclip className="h-3 w-3" />}
      Prescribed format: {name}
    </Button>
  );
}

function RequestForm() {
  const queryClient = useQueryClient();
  const submit = useServerFn(requestCertificate);
  const [type, setType] = useState<"bonafide" | "rank" | "recommendation" | "character" | "fee">("bonafide");
  const [purpose, setPurpose] = useState("");
  const [busy, setBusy] = useState(false);
  const templateRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const template = templateRef.current?.files?.[0];
    if (template && template.size > MAX_TEMPLATE_BYTES) {
      toast.error("Template file is too large (max 10 MB)");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("type", type);
      form.append("purpose", purpose);
      if (template) form.append("template", template);
      await submit({ data: form });
      toast.success("Request submitted");
      setPurpose("");
      if (templateRef.current) templateRef.current.value = "";
      queryClient.invalidateQueries({ queryKey: ["my-certificates"] });
    } catch (err: any) {
      toast.error(err.message ?? "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle>Request a certificate</CardTitle>
        <CardDescription>The admin office will issue a signed PDF.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cert-type">Certificate type</Label>
            <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
              <SelectTrigger id="cert-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bonafide">Bonafide Certificate</SelectItem>
                <SelectItem value="rank">Rank Certificate</SelectItem>
                <SelectItem value="recommendation">Recommendation Letter</SelectItem>
                <SelectItem value="character">Character Certificate</SelectItem>
                <SelectItem value="fee">Fee Certificate</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cert-purpose">Purpose (optional)</Label>
            <Textarea
              id="cert-purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="e.g. Passport application, internship…"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cert-template">Prescribed format / template (optional)</Label>
            <Input id="cert-template" ref={templateRef} type="file" accept={TEMPLATE_ACCEPT} />
            <p className="text-xs text-muted-foreground">
              If the organisation you need this for requires a specific layout, attach it here. PDF, image or Word, up to 10 MB.
            </p>
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Submit request
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function MyRequests() {
  const fetchRequests = useServerFn(listMyCertificateRequests);
  const fetchUrl = useServerFn(getCertificateUrl);
  const { data: requests } = useSuspenseQuery({
    queryKey: ["my-certificates"],
    queryFn: () => fetchRequests(),
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const download = async (id: string) => {
    setBusyId(id);
    try {
      const { url } = await fetchUrl({ data: { requestId: id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Download failed");
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <Award className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No requests yet.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {requests.map((r: any) => (
        <Card key={r.id}>
          <CardContent className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="font-medium">{TYPE_LABELS[r.type] ?? r.type}</p>
              <p className="text-xs text-muted-foreground">
                Requested {new Date(r.requested_at).toLocaleString("en-IN")}
              </p>
              <TemplateLink request={r} />
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={STATUS_VARIANTS[r.status] ?? "outline"} className="capitalize">
                {r.status.replace("_", " ")}
              </Badge>
              {r.status === "completed" && (
                <Button variant="outline" size="sm" onClick={() => download(r.id)} disabled={busyId === r.id}>
                  {busyId === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
                  Download
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function AdminRequests({ canIssue }: { canIssue: boolean }) {
  const queryClient = useQueryClient();
  const fetchRequests = useServerFn(listAllCertificateRequests);
  const generate = useServerFn(generateCertificate);
  const reject = useServerFn(rejectCertificateRequest);
  const fetchUrl = useServerFn(getCertificateUrl);
  const { data: requests } = useSuspenseQuery({
    queryKey: ["all-certificates"],
    queryFn: () => fetchRequests(),
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const run = async (id: string, fn: () => Promise<unknown>, message: string) => {
    setBusyId(id);
    try {
      await fn();
      toast.success(message);
      queryClient.invalidateQueries({ queryKey: ["all-certificates"] });
    } catch (err: any) {
      toast.error(err.message ?? "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <Inbox className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No certificate requests.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {requests.map((r: any) => (
        <Card key={r.id}>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div>
              <p className="font-medium">
                {r.student?.full_name ?? "Unknown"}{" "}
                <span className="text-xs text-muted-foreground">({r.student?.enrollment_code ?? r.student?.computer_code})</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {TYPE_LABELS[r.type] ?? r.type} · {r.student?.branch} · Year {r.student?.year} ·{" "}
                {new Date(r.requested_at).toLocaleDateString("en-IN")}
              </p>
              {r.payload?.purpose && <p className="mt-1 text-sm">Purpose: {r.payload.purpose}</p>}
              <TemplateLink request={r} />
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={STATUS_VARIANTS[r.status] ?? "outline"} className="capitalize">
                {r.status.replace("_", " ")}
              </Badge>
              {canIssue && (r.status === "pending" || r.status === "in_progress") && (
                <>
                  <Button
                    size="sm"
                    disabled={busyId === r.id}
                    onClick={() => run(r.id, () => generate({ data: { requestId: r.id } }), "Certificate generated")}
                  >
                    {busyId === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-1 h-4 w-4" />}
                    Generate PDF
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId === r.id}
                    onClick={() => run(r.id, () => reject({ data: { requestId: r.id } }), "Request rejected")}
                  >
                    <XCircle className="mr-1 h-4 w-4" />
                    Reject
                  </Button>
                </>
              )}
              {r.status === "completed" && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busyId === r.id}
                  onClick={async () => {
                    setBusyId(r.id);
                    try {
                      const { url } = await fetchUrl({ data: { requestId: r.id } });
                      window.open(url, "_blank", "noopener");
                    } catch (err: any) {
                      toast.error(err.message ?? "Download failed");
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  <Download className="mr-1 h-4 w-4" />
                  View PDF
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
