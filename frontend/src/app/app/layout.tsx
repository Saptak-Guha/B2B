"use client";

import { InstituteProvider } from "@/components/app/institute-context";
import { AppShell } from "@/components/app/shell";
import { Skeleton } from "@/components/ui/skeleton";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <InstituteProvider
      fallback={
        <div className="grid min-h-screen lg:grid-cols-[248px_1fr]">
          <div className="hidden border-r p-3 lg:block"><Skeleton className="h-full w-full" /></div>
          <div className="space-y-4 p-6"><Skeleton className="h-8 w-48" /><Skeleton className="h-32 w-full" /><Skeleton className="h-64 w-full" /></div>
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </InstituteProvider>
  );
}
