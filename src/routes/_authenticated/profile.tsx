import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import { getMyProfileDetails, submitProfileChange, getProfileProofUrl } from "@/lib/profile.functions";
import {
  BLOOD_GROUPS,
  EDITABLE_FIELDS,
  FIELD_LABELS,
  PROOF_TYPES,
  canonical,
  extractSuggestions,
  fieldMatchesOcr,
  type EditableField,
  type EditableFieldKey,
  type FieldValue,
  type OcrSuggestions,
  type ProofType,
} from "@/lib/profile-fields";
import { runOcr } from "@/lib/ocr-runner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CheckCircle2, FileSearch, Loader2, Lock, ScanText, Send, ShieldAlert, Paperclip, History } from "lucide-react";

export const Route = createFileRoute("/_authenticated/profile")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    }),
  component: ProfilePage,
  head: () => ({
    meta: [
      { title: "My Profile — StudentDesk" },
      { name: "description", content: "Your institutional records and personal details." },
      { property: "og:title", content: "My Profile — StudentDesk" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const CATEGORY_LABELS: Record<string, string> = { general: "GEN", obc: "OBC", sc: "SC", st: "ST", ews: "EWS" };

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

function ProfilePage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const fetchDetails = useServerFn(getMyProfileDetails);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const { data } = useSuspenseQuery({ queryKey: ["my-profile-details"], queryFn: () => fetchDetails() });

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My Profile</h1>
          <p className="text-muted-foreground">Your institutional records and personal details.</p>
        </div>

        <LockedRecords locked={data.locked} />

        {data.role === "student" ? (
          <>
            <EditableDetails
              // remount (fresh form state) whenever the stored details change, e.g. after an approved request
              key={data.details?.updated_at ?? "none"}
              details={(data.details ?? {}) as Partial<Record<EditableFieldKey, FieldValue>>}
            />
            <RequestHistory requests={data.requests} />
          </>
        ) : (
          <Alert>
            <AlertDescription>Personal and family details are maintained for students only.</AlertDescription>
          </Alert>
        )}
      </div>
    </AppShell>
  );
}

// ---------------------------------------------------------------- locked records

type Locked = Awaited<ReturnType<typeof getMyProfileDetails>>["locked"];

function LockedRecords({ locked }: { locked: Locked }) {
  const items: Array<[string, string | null | undefined]> = [
    ["Full Name", locked.full_name],
    ["Computer Code", locked.computer_code],
    ["University Enrollment Number", locked.enrollment_code],
    ["Institutional Email", locked.institutional_email],
    ["Mobile Number", locked.contact_number],
    ["Department", locked.department],
    ["Course", locked.course],
    ["Academic Year", locked.year ? `${ordinal(locked.year)} Year` : null],
    ["Semester", locked.sem ? `${ordinal(locked.sem)} Sem` : null],
    ["Category", locked.category ? (CATEGORY_LABELS[locked.category] ?? locked.category.toUpperCase()) : null],
    ["Religion", locked.religion],
  ];
  return (
    <Card className="border-primary/30 bg-muted/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Lock className="h-4 w-4 text-primary" />
          Locked Institutional Records (Registrar Office)
        </CardTitle>
        <CardDescription>
          These records come from the Registrar Office and cannot be edited here. Contact the Registrar Office to correct them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-words text-sm font-medium">{value || <span className="text-muted-foreground">Not on record</span>}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- editable details

type OcrState =
  | { status: "idle" }
  | { status: "running"; progress: number }
  | { status: "done"; text: string }
  | { status: "skipped"; reason: string }
  | { status: "error"; reason: string };

const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const NONE = "__none";

function toInputValue(v: FieldValue | undefined) {
  return v === null || v === undefined ? "" : String(v);
}

function EditableDetails({ details }: { details: Partial<Record<EditableFieldKey, FieldValue>> }) {
  const queryClient = useQueryClient();
  const submit = useServerFn(submitProfileChange);
  const fileRef = useRef<HTMLInputElement>(null);

  const initial = useMemo(() => {
    const o = {} as Record<EditableFieldKey, string>;
    for (const f of EDITABLE_FIELDS) o[f.key] = toInputValue(details[f.key]);
    return o;
  }, [details]);

  const [values, setValues] = useState<Record<EditableFieldKey, string>>(initial);
  const [touched, setTouched] = useState<Set<EditableFieldKey>>(new Set());
  const [autofilled, setAutofilled] = useState<Set<EditableFieldKey>>(new Set());
  const [proofType, setProofType] = useState<ProofType>("electricity_bill");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [ocr, setOcr] = useState<OcrState>({ status: "idle" });
  const [suggestions, setSuggestions] = useState<OcrSuggestions | null>(null);
  const [busy, setBusy] = useState(false);

  // --- what changed, in the shape the server expects
  const changes = useMemo(() => {
    const out: Partial<Record<EditableFieldKey, string | number | null>> = {};
    for (const f of EDITABLE_FIELDS) {
      if (canonical(values[f.key]) === canonical(initial[f.key])) continue;
      const raw = values[f.key].trim();
      out[f.key] = f.kind === "percent" ? (raw === "" ? null : Number(raw)) : raw;
    }
    return out;
  }, [values, initial]);
  const changedKeys = Object.keys(changes) as EditableFieldKey[];

  const ocrText = ocr.status === "done" ? ocr.text : "";
  const verdict = useMemo(() => {
    const v = {} as Record<EditableFieldKey, boolean>;
    const imageProof = proofFile ? proofFile.type.startsWith("image/") : false;
    for (const key of changedKeys) {
      v[key] = imageProof && ocr.status === "done" && fieldMatchesOcr(key, changes[key] ?? null, ocrText);
    }
    return v;
  }, [changedKeys, changes, ocr.status, ocrText, proofFile]);
  const unverified = changedKeys.filter((k) => !verdict[k]);

  const setField = (key: EditableFieldKey, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setTouched((prev) => new Set(prev).add(key));
    setAutofilled((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  /** Fill fields the student has not touched with what the OCR found; they can still edit every one. */
  const applySuggestions = (s: OcrSuggestions, alreadyTouched: Set<EditableFieldKey>) => {
    const filled = new Set<EditableFieldKey>();
    setValues((prev) => {
      const next = { ...prev };
      for (const [key, value] of Object.entries(s.fields) as Array<[EditableFieldKey, string | number]>) {
        if (alreadyTouched.has(key)) continue;
        if (canonical(value) === canonical(prev[key])) continue;
        next[key] = String(value);
        filled.add(key);
      }
      return next;
    });
    setAutofilled((prev) => new Set([...prev, ...filled]));
  };

  const onProofChosen = async (file: File | null) => {
    setProofFile(file);
    setSuggestions(null);
    if (!file) {
      setOcr({ status: "idle" });
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      toast.error("Proof file is too large (max 10 MB)");
      if (fileRef.current) fileRef.current.value = "";
      setProofFile(null);
      return;
    }
    if (!file.type.startsWith("image/")) {
      setOcr({
        status: "skipped",
        reason: "PDF proofs cannot be read automatically, so your changes will be sent to a reviewer for approval.",
      });
      return;
    }
    setOcr({ status: "running", progress: 0 });
    try {
      const text = await runOcr(file, (progress) => setOcr({ status: "running", progress }));
      setOcr({ status: "done", text });
      const s = extractSuggestions(text, proofType);
      setSuggestions(s);
      applySuggestions(s, touched);
    } catch (err) {
      console.error("[ocr]", err);
      setOcr({ status: "error", reason: "Could not read the document. Your changes will be sent to a reviewer for approval." });
    }
  };

  const onProofTypeChanged = (next: ProofType) => {
    setProofType(next);
    if (ocr.status === "done") {
      const s = extractSuggestions(ocr.text, next);
      setSuggestions(s);
      applySuggestions(s, touched);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changedKeys.length === 0) {
      toast.error("You haven't changed anything");
      return;
    }
    if (!proofFile) {
      toast.error("Upload a supporting proof document (electricity bill, domicile certificate, marksheet or ID card)");
      return;
    }
    if (ocr.status === "running") {
      toast.error("Please wait for the document to finish scanning");
      return;
    }
    for (const key of changedKeys) {
      const f = EDITABLE_FIELDS.find((x) => x.key === key);
      const v = changes[key];
      if (f?.kind === "percent" && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)) {
        toast.error(`${FIELD_LABELS[key]} must be between 0 and 100`);
        return;
      }
      if (f?.kind === "phone" && typeof v === "string" && v !== "" && !/^\+?\d[\d ]{8,14}\d$/.test(v)) {
        toast.error(`${FIELD_LABELS[key]} must be a valid phone number`);
        return;
      }
    }

    setBusy(true);
    try {
      const form = new FormData();
      form.append("changes", JSON.stringify(changes));
      form.append("proofType", proofType);
      form.append("ocrText", ocrText);
      form.append("proof", proofFile);
      const res = await submit({ data: form });
      if (res.requiresApproval) {
        toast.success("Submitted for approval. A coordinator will review your proof.");
      } else {
        toast.success("Verified against your proof — your profile has been updated.");
      }
      setTouched(new Set());
      setAutofilled(new Set());
      setSuggestions(null);
      setOcr({ status: "idle" });
      setProofFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await queryClient.invalidateQueries({ queryKey: ["my-profile-details"] });
    } catch (err: any) {
      toast.error(err.message ?? "Could not submit your changes");
    } finally {
      setBusy(false);
    }
  };

  const groups = Array.from(new Set(EDITABLE_FIELDS.map((f) => f.group)));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Personal &amp; Family Details</CardTitle>
        <CardDescription>
          Update these details with a supporting document. If every changed value is found on your document it is applied
          immediately; anything you edit or that the document does not show is sent to a coordinator for approval.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-8">
          {groups.map((group) => (
            <section key={group} className="space-y-4">
              <h3 className="text-sm font-semibold text-foreground">{group}</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {EDITABLE_FIELDS.filter((f) => f.group === group).map((f) => (
                  <FieldInput
                    key={f.key}
                    field={f}
                    value={values[f.key]}
                    onChange={(v) => setField(f.key, v)}
                    changed={changedKeys.includes(f.key)}
                    verified={verdict[f.key] === true}
                    autofilled={autofilled.has(f.key)}
                  />
                ))}
              </div>
            </section>
          ))}

          <section className="space-y-4 rounded-lg border border-dashed p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <FileSearch className="h-4 w-4" /> Supporting proof
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="proof-type">Document type</Label>
                <Select value={proofType} onValueChange={(v) => onProofTypeChanged(v as ProofType)}>
                  <SelectTrigger id="proof-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROOF_TYPES.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="proof-file">Upload proof (image or PDF, max 10 MB)</Label>
                <Input
                  id="proof-file"
                  ref={fileRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
                  onChange={(e) => void onProofChosen(e.target.files?.[0] ?? null)}
                />
              </div>
            </div>

            {ocr.status === "running" && (
              <div className="space-y-2">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ScanText className="h-4 w-4 animate-pulse" /> Reading your document…
                </p>
                <Progress value={Math.round(ocr.progress * 100)} />
              </div>
            )}
            {(ocr.status === "skipped" || ocr.status === "error") && (
              <Alert>
                <AlertDescription>{ocr.reason}</AlertDescription>
              </Alert>
            )}
            {ocr.status === "done" && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Document scanned. Detected values were filled in where they
                could be found — please check every field.
              </p>
            )}
            {ocr.status === "done" && suggestions?.address && (
              <div className="rounded-md bg-muted p-3 text-sm">
                <p className="mb-2 font-medium">Address found on the document</p>
                <p className="mb-3 text-muted-foreground">{suggestions.address}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setField("permanent_address", suggestions.address ?? "")}>
                    Use as Permanent Address
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setField("local_address", suggestions.address ?? "")}>
                    Use as Local Address
                  </Button>
                </div>
              </div>
            )}
          </section>

          {changedKeys.length > 0 && (
            <Alert>
              <AlertDescription className="space-y-1">
                <span className="font-medium">
                  {changedKeys.length} change{changedKeys.length === 1 ? "" : "s"}:{" "}
                  {changedKeys.map((k) => FIELD_LABELS[k]).join(", ")}
                </span>
                <span className="flex items-start gap-2 text-sm">
                  {unverified.length === 0 ? (
                    <>
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      Every change matches your document and will be applied immediately.
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      {unverified.map((k) => FIELD_LABELS[k]).join(", ")} cannot be verified from the document and will be sent
                      for approval.
                    </>
                  )}
                </span>
              </AlertDescription>
            </Alert>
          )}

          <Button type="submit" disabled={busy || ocr.status === "running" || changedKeys.length === 0}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Submit changes
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function FieldInput({
  field,
  value,
  onChange,
  changed,
  verified,
  autofilled,
}: {
  field: EditableField;
  value: string;
  onChange: (v: string) => void;
  changed: boolean;
  verified: boolean;
  autofilled: boolean;
}) {
  const id = `f-${field.key}`;
  return (
    <div className={`space-y-2 ${field.kind === "textarea" ? "sm:col-span-2" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{field.label}</Label>
        <span className="flex gap-1">
          {autofilled && (
            <Badge variant="outline" className="text-[10px]">
              from document
            </Badge>
          )}
          {changed && (
            <Badge variant={verified ? "default" : "secondary"} className="text-[10px]">
              {verified ? "verified" : "needs approval"}
            </Badge>
          )}
        </span>
      </div>
      {field.kind === "textarea" ? (
        <Textarea id={id} value={value} maxLength={field.max} rows={3} onChange={(e) => onChange(e.target.value)} />
      ) : field.kind === "blood" ? (
        <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Not set</SelectItem>
            {BLOOD_GROUPS.map((g) => (
              <SelectItem key={g} value={g}>
                {g}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : field.kind === "percent" ? (
        <Input id={id} type="number" inputMode="decimal" min={0} max={100} step="0.01" value={value} onChange={(e) => onChange(e.target.value)} />
      ) : field.kind === "phone" ? (
        <Input id={id} type="tel" inputMode="tel" maxLength={16} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} maxLength={field.max} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- history

type HistoryRow = Awaited<ReturnType<typeof getMyProfileDetails>>["requests"][number];

const STATUS_BADGE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  approved: "default",
  rejected: "destructive",
};

function RequestHistory({ requests }: { requests: HistoryRow[] }) {
  const fetchProofUrl = useServerFn(getProfileProofUrl);
  const [busyId, setBusyId] = useState<string | null>(null);

  const openProof = async (id: string) => {
    setBusyId(id);
    try {
      const { url } = await fetchProofUrl({ data: { requestId: id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Could not open the document");
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" /> My change requests
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {requests.map((r) => {
          const keys = Object.keys((r.requested_changes ?? {}) as Record<string, unknown>) as EditableFieldKey[];
          const label =
            r.status === "pending" ? "Awaiting review" : r.status === "approved" ? (r.requires_approval ? "Approved" : "Auto-verified") : "Rejected";
          return (
            <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium">{keys.map((k) => FIELD_LABELS[k] ?? k).join(", ")}</p>
                <p className="text-xs text-muted-foreground">
                  Submitted {new Date(r.created_at).toLocaleString("en-IN")}
                  {r.reviewed_at && r.requires_approval ? ` · Reviewed ${new Date(r.reviewed_at).toLocaleDateString("en-IN")}` : ""}
                </p>
                {r.status === "rejected" && r.reviewer_remarks && <p className="text-sm">Reason: {r.reviewer_remarks}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={STATUS_BADGE[r.status] ?? "outline"}>{label}</Badge>
                <Button type="button" variant="outline" size="sm" onClick={() => void openProof(r.id)} disabled={busyId === r.id}>
                  {busyId === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />}
                  Proof
                </Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
