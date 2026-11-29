import Link from "next/link";
import { Logo } from "@/components/app/shell";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b px-4 py-4 sm:px-6"><Link href="/"><Logo /></Link></header>
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <p role="note" className="mb-6 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
          Template document — to be reviewed by a qualified lawyer before commercial launch.
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {updated}</p>
        <div className="mt-8 space-y-6 text-sm leading-7 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc text-muted-foreground">
          {children}
        </div>
      </main>
    </div>
  );
}
