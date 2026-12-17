import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import { listCalendarEvents, addCalendarEvent, deleteCalendarEvent } from "@/lib/calendar.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, Plus, Trash2, Loader2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/calendar")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData({ queryKey: ["profile"], queryFn: () => getCurrentProfile() }),
      context.queryClient.ensureQueryData({ queryKey: ["calendar-events"], queryFn: () => listCalendarEvents() }),
    ]),
  component: CalendarPage,
  head: () => ({
    meta: [
      { title: "Academic Calendar — StudentDesk" },
      { name: "description", content: "Upcoming academic events and notices." },
      { property: "og:title", content: "Academic Calendar — StudentDesk" },
      { property: "og:description", content: "Upcoming academic events and notices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function CalendarPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const fetchEvents = useServerFn(listCalendarEvents);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const { data: events } = useSuspenseQuery({ queryKey: ["calendar-events"], queryFn: () => fetchEvents() });
  const isAdmin = profile.role === "admin" || profile.roles.includes("admin");

  const now = new Date();
  const upcoming = events.filter((e: any) => new Date(e.event_date) >= new Date(now.toDateString()));
  const past = events.filter((e: any) => new Date(e.event_date) < new Date(now.toDateString()));

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Academic Calendar</h1>
          <p className="text-muted-foreground">Important dates, exams, and notices.</p>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            <EventSection title="Upcoming" events={upcoming} isAdmin={isAdmin} />
            {past.length > 0 && <EventSection title="Past" events={past} isAdmin={isAdmin} muted />}
          </div>
          {isAdmin && <AddEventForm />}
        </div>
      </div>
    </AppShell>
  );
}

function EventSection({
  title,
  events,
  isAdmin,
  muted,
}: {
  title: string;
  events: any[];
  isAdmin: boolean;
  muted?: boolean;
}) {
  const queryClient = useQueryClient();
  const remove = useServerFn(deleteCalendarEvent);

  const deleteEvent = async (id: string) => {
    try {
      await remove({ data: { id } });
      toast.success("Event deleted");
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    } catch (err: any) {
      toast.error(err.message ?? "Delete failed");
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{title}</h2>
      {events.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <CalendarDays className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No {title.toLowerCase()} events.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {events.map((e: any) => (
            <Card key={e.id} className={muted ? "opacity-60" : undefined}>
              <CardContent className="flex items-center justify-between gap-4 py-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 flex-col items-center justify-center rounded-md bg-primary/10">
                    <span className="text-lg font-bold leading-none text-primary">
                      {new Date(e.event_date).getDate()}
                    </span>
                    <span className="text-[10px] uppercase text-primary">
                      {new Date(e.event_date).toLocaleString("en-IN", { month: "short" })}
                    </span>
                  </div>
                  <div>
                    <p className="font-medium">{e.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(e.event_date).toLocaleDateString("en-IN", { weekday: "long", year: "numeric" })}
                    </p>
                  </div>
                  <Badge variant="secondary" className="capitalize">
                    {e.category}
                  </Badge>
                </div>
                {isAdmin && (
                  <Button variant="ghost" size="sm" onClick={() => deleteEvent(e.id)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

function AddEventForm() {
  const queryClient = useQueryClient();
  const add = useServerFn(addCalendarEvent);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("general");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await add({ data: { title, eventDate: date, category } });
      toast.success("Event added");
      setTitle("");
      setDate("");
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    } catch (err: any) {
      toast.error(err.message ?? "Could not add event");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add event</CardTitle>
        <CardDescription>Visible to all students and staff.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ev-title">Title</Label>
            <Input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ev-date">Date</Label>
            <Input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ev-category">Category</Label>
            <Input id="ev-category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="general" />
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Add event
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
