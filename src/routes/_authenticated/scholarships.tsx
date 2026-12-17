import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { getCurrentProfile } from "@/lib/auth.functions";
import {
  createScholarshipApplication,
  listMyScholarshipApplications,
  listPendingScholarshipApplications,
  reviewScholarshipApplication,
} from "@/lib/scholarships.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, Send, CheckCircle, XCircle, FileText, Inbox } from "lucide-react";

export const Route = createFileRoute("/_authenticated/scholarships")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    }),
  component: ScholarshipsPage,
  head: () => ({
    meta: [
      { title: "Scholarships — StudentDesk" },
      { name: "description", content: "Apply for and track scholarship applications." },
      { property: "og:title", content: "Scholarships — StudentDesk" },
      { property: "og:description", content: "Apply for and track scholarship applications." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const statusLabels: Record<string, string> = {
  pending: "Pending",
  under_review: "Under Review",
  approved: "Approved",
  rejected: "Rejected",
  needs_correction: "Needs Correction",
  submitted: "Submitted",
  coordinator_approved: "Coordinator Approved",
  coordinator_rejected: "Coordinator Rejected",
  admin_approved: "Admin Approved",
  admin_rejected: "Admin Rejected",
};

const statusVariants: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  under_review: "outline",
  approved: "default",
  rejected: "destructive",
  needs_correction: "outline",
  submitted: "secondary",
  coordinator_approved: "default",
  coordinator_rejected: "destructive",
  admin_approved: "default",
  admin_rejected: "destructive",
};

function ScholarshipsPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({
    queryKey: ["profile"],
    queryFn: () => fetchProfile(),
  });

  const isAdmin = profile.role === "admin" || profile.roles.includes("admin");
  const isFaculty = profile.role === "faculty" || profile.roles.includes("faculty");
  const isStudent = profile.role === "student" || profile.roles.includes("student");

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Scholarships</h1>
          <p className="text-muted-foreground">
            {isStudent && "Apply for scholarships and track your application status."}
            {isFaculty && "Review scholarship applications from your department students."}
            {isAdmin && "Final approval for coordinator-recommended scholarship applications."}
          </p>
        </div>

        <Tabs defaultValue={isStudent ? "apply" : "review"} className="space-y-4">
          <TabsList>
            {isStudent && <TabsTrigger value="apply">Apply</TabsTrigger>}
            {isStudent && <TabsTrigger value="my">My Applications</TabsTrigger>}
            {(isFaculty || isAdmin) && <TabsTrigger value="review">Review</TabsTrigger>}
          </TabsList>

          {isStudent && (
            <TabsContent value="apply">
              <ApplyForm />
            </TabsContent>
          )}

          {isStudent && (
            <TabsContent value="my">
              <MyApplications />
            </TabsContent>
          )}

          {(isFaculty || isAdmin) && (
            <TabsContent value="review">
              <ReviewQueue profile={profile} />
            </TabsContent>
          )}
        </Tabs>
      </div>
    </AppShell>
  );
}

function ApplyForm() {
  const create = useServerFn(createScholarshipApplication);
  const [nspId, setNspId] = useState("");
  const [scheme, setScheme] = useState("");
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess(false);
    setLoading(true);

    try {
      await create({
        data: {
          nspDetails: {
            nsp_id: nspId,
            scheme,
            amount: Number(amount) || 0,
          },
          documentIds: [],
        },
      });
      setSuccess(true);
      setNspId("");
      setScheme("");
      setAmount("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit application");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="h-5 w-5 text-primary" />
          New Scholarship Application
        </CardTitle>
        <CardDescription>Enter your National Scholarship Portal (NSP) details below.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {success && (
            <Alert>
              <AlertDescription>Your scholarship application has been submitted successfully.</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="nspId">NSP Application ID</Label>
              <Input
                id="nspId"
                value={nspId}
                onChange={(e) => setNspId(e.target.value)}
                placeholder="e.g. NSP2025001234"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="scheme">Scholarship Scheme</Label>
              <Input
                id="scheme"
                value={scheme}
                onChange={(e) => setScheme(e.target.value)}
                placeholder="e.g. Post Matric Scholarship"
                required
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">Applied Amount (INR)</Label>
            <Input
              id="amount"
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 25000"
              required
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Submit Application
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

type NspDetails = { nsp_id?: string; scheme?: string; amount?: number };
const nsp = (v: unknown): NspDetails => (v && typeof v === "object" ? (v as NspDetails) : {});

function MyApplications() {
  const list = useServerFn(listMyScholarshipApplications);
  const { data: applications } = useSuspenseQuery({
    queryKey: ["my-scholarships"],
    queryFn: () => list(),
  });

  if (!applications || applications.length === 0) {
    return (
      <Card className="py-12 text-center">
        <Inbox className="mx-auto h-10 w-10 text-muted-foreground" />
        <p className="mt-4 text-muted-foreground">You have not submitted any scholarship applications yet.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {applications.map((app) => (
        <Card key={app.id}>
          <CardHeader className="pb-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle className="text-base">{nsp(app.nsp_details).scheme || "Scholarship"}</CardTitle>
                <CardDescription>NSP ID: {nsp(app.nsp_details).nsp_id || "\u2014"}</CardDescription>
              </div>
              <Badge variant={statusVariants[app.status] || "outline"}>
                {statusLabels[app.status] || app.status}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-muted-foreground">
            <p>Applied amount: INR {nsp(app.nsp_details).amount ?? 0}</p>
            {app.coordinator_remarks && <p>Coordinator remarks: {app.coordinator_remarks}</p>}
            {app.admin_remarks && <p>Admin remarks: {app.admin_remarks}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ReviewQueue({ profile }: { profile: { role: string; roles: string[] } }) {
  const list = useServerFn(listPendingScholarshipApplications);
  const review = useServerFn(reviewScholarshipApplication);
  const { data: applications, refetch } = useSuspenseQuery({
    queryKey: ["pending-scholarships"],
    queryFn: () => list(),
  });

  const isAdmin = profile.role === "admin" || profile.roles.includes("admin");
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const act = async (id: string, approve: boolean) => {
    setError("");
    setBusy(id);
    try {
      await review({
        data: {
          applicationId: id,
          status: isAdmin
            ? approve
              ? "admin_approved"
              : "admin_rejected"
            : approve
              ? "coordinator_approved"
              : "coordinator_rejected",
          remarks: remarks[id] || undefined,
        },
      });
      await refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review failed");
    } finally {
      setBusy(null);
    }
  };

  if (!applications || applications.length === 0) {
    return (
      <Card className="py-12 text-center">
        <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
        <p className="mt-4 text-muted-foreground">No applications awaiting your review.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {applications.map((app) => {
        const student = (app as { student?: { full_name?: string; enrollment_code?: string | null; computer_code?: string; branch?: string; year?: number } }).student;
        return (
          <Card key={app.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-base">{student?.full_name || "Student"}</CardTitle>
                  <CardDescription>
                    {student?.enrollment_code ?? student?.computer_code} {student?.branch ? `\u00b7 ${student.branch}` : ""}
                  </CardDescription>
                </div>
                <Badge variant={statusVariants[app.status] || "outline"}>
                  {statusLabels[app.status] || app.status}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-sm text-muted-foreground">
                <p>Scheme: {nsp(app.nsp_details).scheme || "\u2014"}</p>
                <p>NSP ID: {nsp(app.nsp_details).nsp_id || "\u2014"}</p>
                <p>Amount: INR {nsp(app.nsp_details).amount ?? 0}</p>
                {app.coordinator_remarks && <p>Coordinator remarks: {app.coordinator_remarks}</p>}
              </div>
              <Textarea
                placeholder="Remarks (optional)"
                value={remarks[app.id] ?? ""}
                onChange={(e) => setRemarks((r) => ({ ...r, [app.id]: e.target.value }))}
              />
              <div className="flex gap-2">
                <Button onClick={() => act(app.id, true)} disabled={busy === app.id}>
                  {busy === app.id ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="mr-2 h-4 w-4" />
                  )}
                  {isAdmin ? "Approve" : "Recommend"}
                </Button>
                <Button variant="destructive" onClick={() => act(app.id, false)} disabled={busy === app.id}>
                  <XCircle className="mr-2 h-4 w-4" />
                  Reject
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
