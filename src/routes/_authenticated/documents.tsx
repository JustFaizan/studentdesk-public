import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import {
  uploadDocument,
  listMyDocuments,
  listDocuments,
  deleteDocument,
  getDocumentUrl,
} from "@/lib/documents.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { FileText, Upload, Trash2, Download, Loader2, FolderOpen } from "lucide-react";

export const Route = createFileRoute("/_authenticated/documents")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    }),
  component: DocumentsPage,
  head: () => ({
    meta: [
      { title: "Document Locker — StudentDesk" },
      { name: "description", content: "Store and manage your academic documents securely." },
      { property: "og:title", content: "Document Locker — StudentDesk" },
      { property: "og:description", content: "Store and manage your academic documents securely." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const DOC_TYPES = [
  { value: "marksheet_10th", label: "10th Marksheet" },
  { value: "marksheet_12th", label: "12th Marksheet" },
  { value: "marksheet_previous_sem", label: "Previous Semesters Marksheet (Combined PDF)" },
  { value: "income_certificate", label: "Income Certificate" },
  { value: "caste_certificate", label: "Caste Certificate" },
  { value: "fee_receipt", label: "Fee Receipt (Current Session)" },
  { value: "admission_slip", label: "Admission Slip / Allotment Letter" },
  { value: "bank_passbook", label: "Bank Passbook (NPCI Linked)" },
  { value: "id_proof", label: "Government Photo ID Proof" },
  { value: "passport_photo", label: "Passport Size Photograph" },
  { value: "bonafide", label: "Bonafide " },
  { value: "other", label: "Other" },
];
function typeLabel(t: string) {
  return DOC_TYPES.find((d) => d.value === t)?.label ?? t;
}

function DocumentsPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const isStudent = profile.role === "student" || profile.roles.includes("student");
  const isStaff = profile.role !== "student" || profile.roles.includes("admin") || profile.roles.includes("faculty");

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Document Locker</h1>
          <p className="text-muted-foreground">
            {isStudent ? "Upload and manage your academic documents." : "Browse documents uploaded by students."}
          </p>
        </div>
        {isStudent ? (
          <Tabs defaultValue="mine">
            <TabsList>
              <TabsTrigger value="mine">My Documents</TabsTrigger>
              <TabsTrigger value="upload">Upload</TabsTrigger>
            </TabsList>
            <TabsContent value="mine" className="mt-4">
              <MyDocuments />
            </TabsContent>
            <TabsContent value="upload" className="mt-4">
              <UploadForm />
            </TabsContent>
          </Tabs>
        ) : isStaff ? (
          <AllDocuments />
        ) : null}
      </div>
    </AppShell>
  );
}

function UploadForm() {
  const queryClient = useQueryClient();
  const upload = useServerFn(uploadDocument);
  const fileRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState("marksheet_10th");
  const [customTitle, setCustomTitle] = useState(""); // 1. Add state for custom name
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Please choose a file");
      return;
    }
    // Prevent empty custom name if "other" is picked
    if (type === "other" && !customTitle.trim()) {
      toast.error("Please enter the name of the document");
      return;
    }

    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("type", type);
      if (type === "other") {
        form.append("customTitle", customTitle.trim());
      }
      await upload({ data: form });
      toast.success("Document uploaded successfully");
      if (fileRef.current) fileRef.current.value = "";
      setCustomTitle("");
      queryClient.invalidateQueries({ queryKey: ["my-documents"] });
    } catch (err: any) {
      toast.error(err.message ?? "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle>Upload a document</CardTitle>
        <CardDescription>PDF or image, up to 10 MB.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="doc-type">Document type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="doc-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOC_TYPES.map((d) => (
                  <SelectItem key={d.value} value={d.value}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 2. THIS IS THE MISSING INPUT FIELD */}
          {type === "other" && (
            <div className="space-y-2">
              <Label htmlFor="doc-title">Document Name / Description</Label>
              <Input
                id="doc-title"
                placeholder="e.g. Migration Certificate, NOC, Internship Letter"
                maxLength={60}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                required
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="doc-file">File</Label>
            <input
              id="doc-file"
              ref={fileRef}
              type="file"
              accept=".pdf,image/*"
              className="block w-full text-sm text-muted-foreground file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-semibold file:text-primary-foreground hover:file:bg-primary/90"
              required
            />
          </div>

          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            Upload
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function MyDocuments() {
  const queryClient = useQueryClient();
  const fetchDocs = useServerFn(listMyDocuments);
  const fetchUrl = useServerFn(getDocumentUrl);
  const remove = useServerFn(deleteDocument);
  const { data: docs } = useSuspenseQuery({ queryKey: ["my-documents"], queryFn: () => fetchDocs() });
  const [busyId, setBusyId] = useState<string | null>(null);

  const openDoc = async (id: string) => {
    setBusyId(id);
    try {
      const { url } = await fetchUrl({ data: { id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Could not open document");
    } finally {
      setBusyId(null);
    }
  };

  const deleteDoc = async (id: string) => {
    try {
      await remove({ data: { id } });
      toast.success("Document deleted");
      queryClient.invalidateQueries({ queryKey: ["my-documents"] });
    } catch (err: any) {
      toast.error(err.message ?? "Delete failed");
    }
  };

  if (docs.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <FolderOpen className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No documents yet. Upload your first one.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {docs.map((doc: any) => (
        <Card key={doc.id}>
          <CardContent className="flex items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-3">
              <FileText className="h-5 w-5 text-primary" />
              <div>
                <p className="font-medium">{typeLabel(doc.type)}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(doc.uploaded_at).toLocaleString("en-IN")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => openDoc(doc.id)} disabled={busyId === doc.id}>
                {busyId === doc.id ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1 h-4 w-4" />
                )}
                View
              </Button>
              <Button variant="ghost" size="sm" onClick={() => deleteDoc(doc.id)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function AllDocuments() {
  const fetchDocs = useServerFn(listDocuments);
  const fetchUrl = useServerFn(getDocumentUrl);
  const [branch, setBranch] = useState<string>("");
  const [docType, setDocType] = useState<string>("");
  const { data: docs } = useSuspenseQuery({
    queryKey: ["all-documents", branch, docType],
    queryFn: () =>
      fetchDocs({
        data: { branch: branch || undefined, type: docType || undefined },
      }),
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const openDoc = async (id: string) => {
    setBusyId(id);
    try {
      const { url } = await fetchUrl({ data: { id } });
      window.open(url, "_blank", "noopener");
    } catch (err: any) {
      toast.error(err.message ?? "Could not open document");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Select value={docType} onValueChange={setDocType}>
          <SelectTrigger className="w-52">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            {DOC_TYPES.map((d) => (
              <SelectItem key={d.value} value={d.value}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input
          placeholder="Filter by branch (e.g. CSE)"
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          className="h-10 w-52 rounded-md border border-input bg-background px-3 text-sm"
        />
      </div>
      {docs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            No documents match these filters.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {docs.map((doc: any) => (
            <Card key={doc.id}>
              <CardContent className="flex items-center justify-between gap-4 py-4">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-primary" />
                  <div>
                    <p className="font-medium">
                      {doc.student?.full_name ?? "Unknown"}{" "}
                      <span className="text-xs text-muted-foreground">({doc.student?.enrollment_code ?? doc.student?.computer_code})</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {doc.student?.branch} · Year {doc.student?.year} · {new Date(doc.uploaded_at).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <Badge variant="secondary">{typeLabel(doc.type)}</Badge>
                </div>
                <Button variant="outline" size="sm" onClick={() => openDoc(doc.id)} disabled={busyId === doc.id}>
                  {busyId === doc.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
                  View
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
