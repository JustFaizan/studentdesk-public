import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getCurrentProfile } from "@/lib/auth.functions";
import {
  chatWithAssistant,
  createSupportTicket,
  listMyTickets,
  listAllTickets,
  resolveTicket,
} from "@/lib/support.functions";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bot, Send, Loader2, MessageSquare, CheckCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/support")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["profile"],
      queryFn: () => getCurrentProfile(),
    }),
  component: SupportPage,
  head: () => ({
    meta: [
      { title: "Student Support — StudentDesk" },
      { name: "description", content: "Ask the AI assistant or raise a support ticket." },
      { property: "og:title", content: "Student Support — StudentDesk" },
      { property: "og:description", content: "Ask the AI assistant or raise a support ticket." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

type ChatMessage = { role: "user" | "assistant"; content: string; escalate?: boolean };

function SupportPage() {
  const fetchProfile = useServerFn(getCurrentProfile);
  const { data: profile } = useSuspenseQuery({ queryKey: ["profile"], queryFn: () => fetchProfile() });
  const isStudent = profile.role === "student" || profile.roles.includes("student");
  const isStaff = !isStudent || profile.roles.includes("admin") || profile.roles.includes("faculty");

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Student Support</h1>
          <p className="text-muted-foreground">
            {isStudent ? "Chat with the assistant or raise a ticket." : "Respond to escalated student tickets."}
          </p>
        </div>
        {isStudent && (
          <Tabs defaultValue="chat">
            <TabsList>
              <TabsTrigger value="chat">AI Assistant</TabsTrigger>
              <TabsTrigger value="tickets">My Tickets</TabsTrigger>
            </TabsList>
            <TabsContent value="chat" className="mt-4">
              <ChatPanel />
            </TabsContent>
            <TabsContent value="tickets" className="mt-4">
              <MyTickets />
            </TabsContent>
          </Tabs>
        )}
        {isStaff && <StaffTickets />}
      </div>
    </AppShell>
  );
}

function ChatPanel() {
  const chat = useServerFn(chatWithAssistant);
  const createTicket = useServerFn(createSupportTicket);
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hi! I'm the StudentDesk assistant. Ask me about scholarships, documents, certificates, or campus procedures.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setBusy(true);
    try {
      const history = next.slice(-12).map((m) => ({ role: m.role, content: m.content }));
      const res = await chat({ data: { message: text, history } });
      setMessages([...next, { role: "assistant", content: res.reply, escalate: res.escalate }]);
    } catch (err: any) {
      setMessages([...next, { role: "assistant", content: err.message ?? "Something went wrong." }]);
    } finally {
      setBusy(false);
    }
  };

  const escalate = async (content: string) => {
    try {
      await createTicket({ data: { query: content } });
      toast.success("Ticket raised — the office will respond soon.");
      queryClient.invalidateQueries({ queryKey: ["my-tickets"] });
    } catch (err: any) {
      toast.error(err.message ?? "Could not create ticket");
    }
  };

  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

  return (
    <Card className="flex h-[560px] flex-col">
      <CardHeader className="border-b border-border">
        <CardTitle className="flex items-center gap-2 text-base">
          <Bot className="h-5 w-5 text-primary" /> StudentDesk Assistant
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col overflow-hidden p-0">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={
                  m.role === "user"
                    ? "max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
                    : "max-w-[80%] rounded-lg bg-muted px-3 py-2 text-sm"
                }
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
                {m.escalate && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => escalate(lastUserMessage || m.content)}
                  >
                    Raise a support ticket
                  </Button>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex justify-start">
              <div className="rounded-lg bg-muted px-3 py-2">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        <div className="flex gap-2 border-t border-border p-3">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your question…"
            onKeyDown={(e) => e.key === "Enter" && send()}
          />
          <Button onClick={send} disabled={busy || !input.trim()} size="icon">
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function MyTickets() {
  const fetchTickets = useServerFn(listMyTickets);
  const { data: tickets } = useSuspenseQuery({ queryKey: ["my-tickets"], queryFn: () => fetchTickets() });

  if (tickets.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <MessageSquare className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No tickets yet.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {tickets.map((t: any) => (
        <Card key={t.id}>
          <CardContent className="space-y-2 py-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString("en-IN")}</p>
              <Badge variant={t.status === "resolved" ? "default" : "secondary"} className="capitalize">
                {t.status}
              </Badge>
            </div>
            <p className="text-sm font-medium">{t.query}</p>
            {t.answer && <p className="rounded-md bg-muted p-3 text-sm">{t.answer}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function StaffTickets() {
  const queryClient = useQueryClient();
  const fetchTickets = useServerFn(listAllTickets);
  const resolve = useServerFn(resolveTicket);
  const { data: tickets } = useSuspenseQuery({ queryKey: ["all-tickets"], queryFn: () => fetchTickets() });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const submitAnswer = async (ticketId: string) => {
    const answer = answers[ticketId]?.trim();
    if (!answer) {
      toast.error("Write an answer first");
      return;
    }
    setBusyId(ticketId);
    try {
      await resolve({ data: { ticketId, answer } });
      toast.success("Ticket resolved");
      queryClient.invalidateQueries({ queryKey: ["all-tickets"] });
    } catch (err: any) {
      toast.error(err.message ?? "Could not resolve ticket");
    } finally {
      setBusyId(null);
    }
  };

  if (tickets.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <MessageSquare className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No tickets.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {tickets.map((t: any) => (
        <Card key={t.id}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">
                {t.student?.full_name ?? "Unknown"}{" "}
                <span className="text-xs font-normal text-muted-foreground">({t.student?.enrollment_code ?? t.student?.computer_code})</span>
              </CardTitle>
              <Badge variant={t.status === "resolved" ? "default" : "secondary"} className="capitalize">
                {t.status}
              </Badge>
            </div>
            <CardDescription>{new Date(t.created_at).toLocaleString("en-IN")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{t.query}</p>
            {t.status === "resolved" && t.answer ? (
              <p className="rounded-md bg-muted p-3 text-sm">{t.answer}</p>
            ) : (
              <div className="space-y-2">
                <Textarea
                  placeholder="Write your answer…"
                  value={answers[t.id] ?? ""}
                  onChange={(e) => setAnswers({ ...answers, [t.id]: e.target.value })}
                />
                <Button size="sm" onClick={() => submitAnswer(t.id)} disabled={busyId === t.id}>
                  {busyId === t.id ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="mr-1 h-4 w-4" />
                  )}
                  Resolve
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
