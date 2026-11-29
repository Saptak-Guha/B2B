"use client";

import {
  BarChart3, Bell, BookOpen, Building2, CalendarClock, ChevronsUpDown, CreditCard, GraduationCap, LayoutDashboard,
  LogOut, Menu, MessagesSquare, Moon, Plug, Settings, Sun, Users, Workflow, Contact,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { relTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useInstitute } from "./institute-context";

const NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/leads", label: "Leads", icon: Contact },
  { href: "/app/conversations", label: "Conversations", icon: MessagesSquare },
  { href: "/app/courses", label: "Courses", icon: GraduationCap },
  { href: "/app/appointments", label: "Appointments", icon: CalendarClock },
  { href: "/app/automations", label: "Automations", icon: Workflow },
  { href: "/app/knowledge", label: "Knowledge Base", icon: BookOpen },
  { href: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/app/integrations", label: "Integrations", icon: Plug, owner: true },
  { href: "/app/team", label: "Team", icon: Users },
  { href: "/app/subscription", label: "Subscription", icon: CreditCard, owner: true },
  { href: "/app/settings", label: "Settings", icon: Settings, owner: true },
];

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <span className="grid size-7 place-items-center rounded-lg bg-brand-gradient text-xs font-bold text-white shadow-sm">AF</span>
      AdmitFlow AI
    </span>
  );
}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle dark mode" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Sun className="hidden size-4 dark:block" />
      <Moon className="size-4 dark:hidden" />
    </Button>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const { isOwner } = useInstitute();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV.filter((n) => isOwner || !n.owner).map((n) => {
        const active = n.href === "/app" ? path === "/app" : path.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
            )}
          >
            <n.icon className={cn("size-4", active && "text-primary")} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

function InstituteSwitcher() {
  const { me, membership, switchTo } = useInstitute();
  if (me.memberships.length < 2) {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-2 text-sm">
        <Building2 className="size-4 text-muted-foreground" />
        <span className="truncate font-medium">{membership.name}</span>
      </div>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-lg border bg-background px-2.5 py-2 text-left text-sm hover:bg-muted">
        <Building2 className="size-4 text-muted-foreground" />
        <span className="flex-1 truncate font-medium">{membership.name}</span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch institute</DropdownMenuLabel>
          {me.memberships.map((m) => (
            <DropdownMenuItem key={m.institute_id} onClick={() => switchTo(m.institute_id)}>
              <span className="flex-1 truncate">{m.name}</span>
              <span className="text-xs text-muted-foreground capitalize">{m.role}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Notifications() {
  const { base } = useInstitute();
  const router = useRouter();
  const n = useApi<Notification[]>(`${base}/notifications`, { pollMs: 30000 });
  const unread = (n.data ?? []).filter((x) => !x.read_at).length;
  return (
    <DropdownMenu onOpenChange={(open) => { if (!open && unread) void api(`${base}/notifications/read`, { method: "POST", quiet: true }).then(() => n.reload(true)); }}>
      <DropdownMenuTrigger className="relative inline-flex size-8 items-center justify-center rounded-lg hover:bg-muted" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">{unread > 9 ? "9+" : unread}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {(n.data ?? []).length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>}
          {(n.data ?? []).slice(0, 12).map((x) => (
            <DropdownMenuItem key={x.id} className="flex-col items-start gap-0.5 py-2" onClick={() => x.link && router.push(x.link)}>
              <span className={cn("text-sm", !x.read_at && "font-semibold")}>{x.title}</span>
              {x.body && <span className="line-clamp-2 text-xs text-muted-foreground">{x.body}</span>}
              <span className="text-[11px] text-muted-foreground">{relTime(x.created_at)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { me, membership } = useInstitute();
  const router = useRouter();
  const initials = (me.full_name || me.email).split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary" aria-label="Account menu">
        {initials}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block truncate text-sm text-foreground">{me.full_name || me.email}</span>
            <span className="block truncate font-normal">{me.email} · {membership.role}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {me.is_super_admin && <DropdownMenuItem onClick={() => router.push("/admin")}>Super admin console</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => router.push("/onboarding?new=1")}>Add another institute</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={async () => { await supabase().auth.signOut(); router.replace("/login"); }}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { institute } = useInstitute();
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col gap-4 border-r bg-sidebar p-3 lg:flex">
        <Link href="/app" className="px-1.5 py-1"><Logo /></Link>
        <InstituteSwitcher />
        <div className="flex-1 overflow-y-auto"><NavLinks /></div>
        <p className="px-2 text-[11px] text-muted-foreground">Asia/Kolkata · v1.0</p>
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 gap-4 bg-sidebar p-3">
          <SheetTitle className="px-1.5 py-1"><Logo /></SheetTitle>
          <InstituteSwitcher />
          <NavLinks onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu className="size-4" /></Button>
          <div className="flex-1 truncate text-sm text-muted-foreground lg:hidden">{institute.name}</div>
          <div className="hidden flex-1 lg:block" />
          {institute.status === "trial" && (
            <Link href="/app/subscription" className="hidden rounded-full bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning sm:inline">Trial</Link>
          )}
          <ThemeToggle />
          <Notifications />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
