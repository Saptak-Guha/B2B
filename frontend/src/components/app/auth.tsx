"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";
import { Logo, ThemeToggle } from "./shell";

export function AuthCard({ title, subtitle, children, footer }: {
  title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-accent/60 to-background px-4 py-10">
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <Link href="/" className="mb-6"><Logo className="text-lg" /></Link>
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm">
        <h1 className="text-lg font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </div>
      {footer && <div className="mt-4 text-sm text-muted-foreground">{footer}</div>}
    </div>
  );
}

/** Role-based redirect after login. `next` is only honoured for same-site relative paths. */
export async function routeAfterLogin(): Promise<string> {
  const next = new URLSearchParams(window.location.search).get("next");
  const me = await api<Me>("/me");
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  if (me.is_super_admin && !me.memberships.length) return "/admin";
  if (!me.memberships.length) return "/onboarding";
  if (!me.memberships.some((m) => m.onboarding_completed) && me.memberships[0].role === "owner") return "/onboarding";
  return "/app";
}
