import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import {
  getMyNoDues,
  startNoDuesRequest,
  issueHandoverOtp,
  listNoDuesForStaff,
  markNoDuesCheckpoint,
  lookupNoDuesByComputerCode,
  dispenseMarksheet,
} from "@/lib/nodues.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckCircle2, ClipboardCheck, Loader2, KeyRound, Search, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/_authenticated/nodues")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({ queryKey: ["profile"], queryFn: () => getCurrentProfile() }),
  component: NoDuesPage,
  head: () => ({
    meta: [
      { title: "No Dues Clearance — StudentDesk" },
      { name: "description", content: "Track your 10-point No Dues clearance and collect your final marksheet." },
      { property: "og:title", content: "No Dues Clearance — StudentDesk" },
      { property: "og:description", content: "Track your 10-point No Dues clearance and collect your final marksheet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

type Dept = { key: string; name: string; sort_order: number; is_gating: boolean; is_conditional: boolean };
type Checkpoint = {
  request_id: string;
  department_key: string;
  status: string;
  due_amount: number | null;
  remarks: string | null;
  cleared_at: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  cleared: "Cleared",
  due_pending: "Due pending",
  na: "N/A",
};
const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  cleared: "default",
  due_pending: "destructive",
  na: "outline",
};

function NoDuesPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const isStudent = profile.role === "student";
  const isStaff = profile.role === "admin" || profile.role === "faculty";

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">No Dues Clearance</h1>
          <p className="text-muted-foreground">
            {isStudent
              ? "Track the 10 clearance checkpoints required to collect your final marksheet."
              : "Clear checkpoints for your department and hand over marksheets at the Student Section counter."}
          </p>
        </div>
        {isStudent && <StudentView />}
        {isStaff && <StaffView isAdmin={profile.role === "admin"} />}
      </div>
    </AppShell>
  );
}

function CheckpointList({ departments, checkpoints }: { departments: Dept[]; checkpoints: Checkpoint[] }) {
  const byKey = new Map(checkpoints.map((c) => [c.department_key, c]));
  return (
    <div className="divide-y divide-border rounded-md border border-border">
      {departments.map((d) => {
        const c = byKey.get(d.key);
        const status = c?.status ?? "pending";
        return (
          <div key={d.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div>
              <p className="text-sm font-medium">
                {d.sort_order}. {d.name}
              </p>
              {c?.status === "due_pending" && (
                <p className="text-xs text-destructive">
                  Due: INR {c.due_amount}
                  {c.remarks ? ` — ${c.remarks}` : ""}
                </p>
              )}
              {c?.status !== "due_pending" && c?.remarks && <p className="text-xs text-muted-foreground">{c.remarks}</p>}
            </div>
            <Badge variant={STATUS_VARIANT[status] ?? "outline"}>{STATUS_LABEL[status] ?? status}</Badge>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ student

function StudentView() {
  const queryClient = useQueryClient();
  const fetchMine = useServerFn(getMyNoDues);
  const start = useServerFn(startNoDuesRequest);
  const issueOtp = useServerFn(issueHandoverOtp);
  const { data } = useSuspenseQuery({ queryKey: ["my-nodues"], queryFn: () => fetchMine() });

  const [usesTransport, setUsesTransport] = useState(false);
  const [hostel, setHostel] = useState<"none" | "boys" | "girls">("none");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ code: string; expiresAt: string; emailed: boolean } | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["my-nodues"] });

  const onStart = async () => {
    setBusy(true);
    try {
      await start({ data: { usesTransport, hostel } });
      toast.success("No Dues request started");
      await refresh();
    } catch (err: any) {
      toast.error(err.message ?? "Could not start the request");
    } finally {
      setBusy(false);
    }
  };

  const onOtp = async () => {
    setBusy(true);
    try {
      setShown(await issueOtp());
      await refresh();
    } catch (err: any) {
      toast.error(err.message ?? "Could not generate the code");
    } finally {
      setBusy(false);
    }
  };

  if (!data.request) {
    return (
      <Card className="max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-primary" /> Start your No Dues request
          </CardTitle>
          <CardDescription>Transport and hostel checkpoints are marked N/A if they do not apply to you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2">
            <Checkbox id="transport" checked={usesTransport} onCheckedChange={(v) => setUsesTransport(v === true)} />
            <Label htmlFor="transport">I use the college bus (transport)</Label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hostel">Hostel</Label>
            <Select value={hostel} onValueChange={(v) => setHostel(v as typeof hostel)}>
              <SelectTrigger id="hostel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Day scholar (no hostel)</SelectItem>
                <SelectItem value="boys">Boys hostel</SelectItem>
                <SelectItem value="girls">Girls hostel</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={onStart} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Start request
          </Button>
        </CardContent>
      </Card>
    );
  }

  const req = data.request;
  return (
    <div className="space-y-4">
      {req.status === "dispensed" && (
        <Alert>
          <AlertDescription>Your final marksheet was handed over on {new Date(req.dispensed_at ?? "").toLocaleString("en-IN")}.</AlertDescription>
        </Alert>
      )}
      {req.status === "cleared" && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-5 w-5 text-primary" /> All dues cleared
            </CardTitle>
            <CardDescription>
              Show your computer code and this one-time code at the Student Section counter to collect your marksheet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {shown ? (
              <div className="rounded-md border border-border bg-muted/40 p-4 text-center">
                <p className="font-mono text-3xl font-semibold tracking-[0.4em]">{shown.code}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Valid until {new Date(shown.expiresAt).toLocaleTimeString("en-IN")}
                  {shown.emailed ? " · also sent to your e-mail" : ""}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {data.otp.active
                  ? `A code was issued (valid until ${new Date(data.otp.expiresAt ?? "").toLocaleTimeString("en-IN")}). Generate a fresh one to view it here.`
                  : "Generate your hand-over code when you are at the counter."}
              </p>
            )}
            <Button onClick={onOtp} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
              {shown || data.otp.active ? "Generate a new code" : "Show my hand-over code"}
            </Button>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Clearance checkpoints</CardTitle>
          <CardDescription>Checkpoints 1–9 must be cleared (or N/A) before the marksheet can be collected.</CardDescription>
        </CardHeader>
        <CardContent>
          <CheckpointList departments={data.departments as Dept[]} checkpoints={data.checkpoints as Checkpoint[]} />
        </CardContent>
      </Card>
    </div>
  );
}

// -------------------------------------------------------------------- staff

function StaffView({ isAdmin }: { isAdmin: boolean }) {
  // The Marksheet Counter is for admins and for the faculty coordinator mapped to the Student Section.
  const list = useServerFn(listNoDuesForStaff);
  const { data: staffData } = useSuspenseQuery({ queryKey: ["nodues-queue"], queryFn: () => list() });
  const canUseCounter = isAdmin || staffData.canDispense;
  return (
    <Tabs defaultValue="queue">
      <TabsList>
        <TabsTrigger value="queue">Clearance Queue</TabsTrigger>
        {canUseCounter && <TabsTrigger value="counter">Marksheet Counter</TabsTrigger>}
      </TabsList>
      <TabsContent value="queue" className="mt-4">
        <ClearanceQueue />
      </TabsContent>
      {canUseCounter && (
        <TabsContent value="counter" className="mt-4">
          <Counter />
        </TabsContent>
      )}
    </Tabs>
  );
}

function ClearanceQueue() {
  const queryClient = useQueryClient();
  const list = useServerFn(listNoDuesForStaff);
  const mark = useServerFn(markNoDuesCheckpoint);
  const { data } = useSuspenseQuery({ queryKey: ["nodues-queue"], queryFn: () => list() });
  const [busy, setBusy] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});

  const depts = data.departments as Dept[];
  const act = async (
    requestId: string,
    departmentKey: string,
    status: "cleared" | "due_pending" | "na" | "pending",
  ) => {
    const k = `${requestId}:${departmentKey}`;
    const amount = Number(amounts[k]);
    if (status === "due_pending" && !(amount > 0)) {
      toast.error("Enter the due amount");
      return;
    }
    setBusy(k);
    try {
      await mark({
        data: {
          requestId,
          departmentKey: departmentKey as never,
          status,
          ...(status === "due_pending" ? { dueAmount: amount } : {}),
          ...(remarks[k] ? { remarks: remarks[k] } : {}),
        },
      });
      toast.success("Checkpoint updated");
      await queryClient.invalidateQueries({ queryKey: ["nodues-queue"] });
    } catch (err: any) {
      toast.error(err.message ?? "Update failed");
    } finally {
      setBusy(null);
    }
  };

  if (data.requests.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">No open No Dues requests.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {data.requests.map((r: any) => {
        const cps = (r.checkpoints ?? []) as Checkpoint[];
        const mine = depts.filter((d) => data.actionable.includes(d.key));
        return (
          <Card key={r.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-base">{r.student?.full_name ?? "Student"}</CardTitle>
                  <CardDescription>
                    {r.student?.computer_code}
                    {r.student?.enrollment_code ? ` · ${r.student.enrollment_code}` : ""}
                    {r.student?.branch ? ` · ${r.student.branch}` : ""}
                  </CardDescription>
                </div>
                <Badge variant={r.status === "cleared" ? "default" : "secondary"}>
                  {r.status === "cleared" ? "All Dues Cleared" : "In progress"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <CheckpointList departments={depts} checkpoints={cps} />
              {mine.map((d) => {
                const k = `${r.id}:${d.key}`;
                const cur = cps.find((c) => c.department_key === d.key)?.status ?? "pending";
                return (
                  <div key={d.key} className="space-y-2 rounded-md border border-dashed border-border p-3">
                    <p className="text-sm font-medium">
                      {d.name} <span className="text-xs text-muted-foreground">({STATUS_LABEL[cur]})</span>
                    </p>
                    <div className="grid gap-2 md:grid-cols-[140px_1fr]">
                      <Input
                        type="number"
                        min={1}
                        placeholder="Due amount"
                        value={amounts[k] ?? ""}
                        onChange={(e) => setAmounts((a) => ({ ...a, [k]: e.target.value }))}
                      />
                      <Textarea
                        rows={1}
                        placeholder="Remarks (optional)"
                        maxLength={500}
                        value={remarks[k] ?? ""}
                        onChange={(e) => setRemarks((a) => ({ ...a, [k]: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={busy === k} onClick={() => act(r.id, d.key, "cleared")}>
                        {busy === k ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1 h-4 w-4" />}
                        Clear
                      </Button>
                      <Button size="sm" variant="destructive" disabled={busy === k} onClick={() => act(r.id, d.key, "due_pending")}>
                        Due pending
                      </Button>
                      {d.is_conditional && (
                        <Button size="sm" variant="outline" disabled={busy === k} onClick={() => act(r.id, d.key, "na")}>
                          Mark N/A
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" disabled={busy === k} onClick={() => act(r.id, d.key, "pending")}>
                        Reset
                      </Button>
                    </div>
                  </div>
                );
              })}
              {mine.length === 0 && (
                <p className="text-xs text-muted-foreground">You are not assigned to any checkpoint yet.</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Counter() {
  const lookup = useServerFn(lookupNoDuesByComputerCode);
  const dispense = useServerFn(dispenseMarksheet);
  const [code, setCode] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof lookupNoDuesByComputerCode>> | null>(null);
  const [done, setDone] = useState(false);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setDone(false);
    setOtp("");
    setResult(null);
    setBusy(true);
    try {
      setResult(await lookup({ data: { computerCode: code } }));
    } catch (err: any) {
      setError(err.message ?? "Lookup failed");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!result?.request) return;
    setError("");
    setBusy(true);
    try {
      await dispense({ data: { requestId: result.request.id, otp } });
      setDone(true);
      toast.success("Marksheet marked as dispensed");
      setResult(await lookup({ data: { computerCode: code } }));
    } catch (err: any) {
      setError(err.message ?? "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Student Section counter</CardTitle>
          <CardDescription>Enter the student's computer code, confirm the green status, then enter their OTP.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={search} className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Computer code, e.g. 90001" maxLength={20} required />
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
              Look up
            </Button>
          </form>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {result && (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle className="text-base">{result.student.full_name}</CardTitle>
                <CardDescription>
                  {result.student.computer_code}
                  {result.student.enrollment_code ? ` · ${result.student.enrollment_code}` : ""}
                  {result.student.branch ? ` · ${result.student.branch}` : ""}
                </CardDescription>
              </div>
              {result.request?.status === "dispensed" ? (
                <Badge variant="outline">Marksheet dispensed</Badge>
              ) : result.allCleared ? (
                <Badge className="bg-green-600 text-white hover:bg-green-600">All Dues Cleared</Badge>
              ) : (
                <Badge variant="destructive">{result.request ? "Dues pending" : "No request"}</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.request && (
              <CheckpointList departments={result.departments as Dept[]} checkpoints={result.checkpoints as Checkpoint[]} />
            )}
            {result.allCleared && !done && (
              <div className="space-y-3">
                <Label htmlFor="handover-otp">Student's one-time code</Label>
                <InputOTP id="handover-otp" maxLength={6} value={otp} onChange={setOtp} inputMode="numeric">
                  <InputOTPGroup>
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <InputOTPSlot key={i} index={i} />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
                <Button onClick={confirm} disabled={busy || otp.length !== 6}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Verify &amp; dispense marksheet
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
