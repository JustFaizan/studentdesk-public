import { useState } from "react";
import { Link, useRouter, useLocation } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { enabledFeatures } from "@/config/features";
import { BrandLogo } from "@/components/brand-logo";
import {
  GraduationCap,
  LayoutDashboard,
  FileText,
  Printer,
  MessageSquare,
  CalendarDays,
  LogOut,
  Menu,
  Shield,
  User,
  UserCheck,
  ClipboardCheck,
} from "lucide-react";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  User,
  UserCheck,
  GraduationCap,
  FileText,
  ClipboardCheck,
  Printer,
  MessageSquare,
  CalendarDays,
};

interface AppShellProps {
  children: React.ReactNode;
  profile: {
    full_name: string;
    role: string;
    roles: string[];
    enrollment_code?: string | null;
    computer_code?: string;
  };
}

export function AppShell({ children, profile }: AppShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const isAdmin = profile.role === "admin" || profile.roles.includes("admin");
  const isFaculty = profile.role === "faculty" || profile.roles.includes("faculty");
  const isStudent = profile.role === "student" || profile.roles.includes("student");

  const hasRole = (r: string) => profile.role === r || profile.roles.includes(r);
  const featureItems = enabledFeatures()
    .filter((f) => f.roles.some(hasRole))
    .map((f) => ({ label: f.name, to: f.route, icon: ICONS[f.icon] ?? FileText, show: true }));

  const navItems = [
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard, show: true },
    ...featureItems,
    { label: "Admin", to: "/admin", icon: Shield, show: isAdmin },
  ];

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    queryClient.clear(); // never leak one user's cached data to the next session
    router.navigate({ to: "/auth", replace: true });
  };

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-20 items-center border-b border-border px-5">
        <BrandLogo />
      </div>
      <ScrollArea className="flex-1 px-3 py-4">
        <nav className="flex flex-col gap-1">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  onClick={() => setOpen(false)}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
        </nav>
      </ScrollArea>
      <div className="border-t border-border p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
            <User className="h-4 w-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{profile.full_name}</p>
            <p className="truncate text-xs text-muted-foreground capitalize">{profile.role}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" className="w-full" onClick={handleSignOut}>
          <LogOut className="mr-2 h-4 w-4" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 flex-col border-r border-border lg:flex">
        {SidebarContent}
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild className="lg:hidden">
          <Button variant="ghost" size="icon" className="fixed left-4 top-4 z-50">
            <Menu className="h-5 w-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-64 p-0">
          {SidebarContent}
        </SheetContent>
      </Sheet>

      <main className="flex-1 overflow-auto">
        <div className="flex h-20 items-center justify-end border-b border-border px-6 lg:justify-end">
          <div className="flex items-center gap-4">
            <div className="hidden text-right md:block">
              <p className="text-sm font-medium">{profile.full_name}</p>
              <p className="text-xs text-muted-foreground">{profile.computer_code ?? profile.enrollment_code}</p>
            </div>
          </div>
        </div>
        <div className="p-4 md:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
