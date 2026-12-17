import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getCurrentProfile } from "@/lib/auth.functions";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { FileText, GraduationCap, MessageSquare, CalendarDays, Printer, ClipboardCheck } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({
  loader: ({ context }) => context.queryClient.ensureQueryData({
    queryKey: ["profile"],
    queryFn: () => getCurrentProfile(),
  }),
  component: DashboardPage,
  head: () => ({
    meta: [
      { title: "Dashboard — StudentDesk" },
      { name: "description", content: "StudentDesk dashboard for scholarship, documents, certificates, and support." },
      { property: "og:title", content: "Dashboard — StudentDesk" },
      { property: "og:description", content: "StudentDesk dashboard for scholarship, documents, certificates, and support." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function DashboardPage() {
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
          <h1 className="text-2xl font-semibold tracking-tight">Welcome, {profile.full_name}</h1>
          <p className="text-muted-foreground">
            {isAdmin && "Administration portal"}
            {isFaculty && "Faculty coordinator portal"}
            {isStudent && "Student portal"}
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(isStudent || isAdmin) && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base font-medium">
                  <GraduationCap className="h-5 w-5 text-primary" />
                  Scholarships
                </CardTitle>
                <CardDescription>Apply and track scholarship status</CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link to="/scholarships">View Scholarships</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <FileText className="h-5 w-5 text-primary" />
                Document Locker
              </CardTitle>
              <CardDescription>Store and reuse certificates</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/documents">Open Locker</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <FileText className="h-5 w-5 text-primary" />
                Certificates
              </CardTitle>
              <CardDescription>Request college certificates</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/certificates">Request Certificate</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <ClipboardCheck className="h-5 w-5 text-primary" />
                No Dues
              </CardTitle>
              <CardDescription>10-point clearance and marksheet hand-over</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/nodues">{isStudent ? "Track Clearance" : "Open Clearance"}</Link>
              </Button>
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base font-medium">
                  <Printer className="h-5 w-5 text-primary" />
                  Batch Printing
                </CardTitle>
                <CardDescription>Generate bundles with QR codes</CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link to="/printing">Print Bundles</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <MessageSquare className="h-5 w-5 text-primary" />
                Support
              </CardTitle>
              <CardDescription>Chatbot and support tickets</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/support">Get Help</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <CalendarDays className="h-5 w-5 text-primary" />
                Calendar
              </CardTitle>
              <CardDescription>Deadlines, exams, and holidays</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/calendar">View Calendar</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
