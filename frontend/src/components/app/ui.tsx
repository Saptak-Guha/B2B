"use client";

import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { STAGE_LABEL, type Stage } from "@/lib/format";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, description, action, icon: Icon = Inbox }: {
  title: string; description?: string; action?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center">
      <div className="mb-3 rounded-full bg-accent p-3 text-primary"><Icon className="size-5" /></div>
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="mb-2 size-5 text-destructive" />
      <p className="font-medium">Couldn&apos;t load this</p>
      <p className="mt-1 text-sm text-muted-foreground">{error.message}</p>
      {retry && <Button variant="outline" size="sm" className="mt-4" onClick={retry}>Try again</Button>}
    </div>
  );
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
    </div>
  );
}

/** Renders loading / error / empty / content consistently. */
export function Async<T>({ state, empty, children, skeleton }: {
  state: { data?: T; error: Error | null; loading: boolean; reload: () => void };
  empty?: (d: T) => React.ReactNode | null;
  children: (d: T) => React.ReactNode;
  skeleton?: React.ReactNode;
}) {
  if (state.error) return <ErrorState error={state.error} retry={() => state.reload()} />;
  if (state.loading || state.data === undefined) return <>{skeleton ?? <LoadingRows />}</>;
  const e = empty?.(state.data);
  if (e) return <>{e}</>;
  return <>{children(state.data)}</>;
}

export function StatCard({ label, value, hint, icon: Icon, tone = "primary" }: {
  label: string; value: React.ReactNode; hint?: string; icon?: React.ComponentType<{ className?: string }>;
  tone?: "primary" | "success" | "warning" | "destructive" | "brand";
}) {
  const tones = {
    primary: "bg-primary/10 text-primary", success: "bg-success/10 text-success", warning: "bg-warning/10 text-warning",
    destructive: "bg-destructive/10 text-destructive", brand: "bg-brand-2/10 text-brand-2",
  };
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {Icon && <div className={cn("rounded-lg p-2", tones[tone])}><Icon className="size-4" /></div>}
      </CardContent>
    </Card>
  );
}

const STAGE_TONE: Record<Stage, string> = {
  new_enquiry: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  contacted: "bg-cyan-500/10 text-cyan-800 dark:text-cyan-300",
  qualified: "bg-teal-500/10 text-teal-800 dark:text-teal-300",
  counselling_scheduled: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  demo_attended: "bg-orange-500/10 text-orange-800 dark:text-orange-300",
  admission_pending: "bg-yellow-500/15 text-yellow-800 dark:text-yellow-300",
  admission_confirmed: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  lost: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
};

export function StageBadge({ stage }: { stage: Stage }) {
  return <Badge variant="outline" className={cn("border-transparent font-medium", STAGE_TONE[stage])}>{STAGE_LABEL[stage]}</Badge>;
}

export function StatusBadge({ value, tone }: { value: string; tone?: "success" | "warning" | "destructive" | "muted" | "primary" }) {
  const t = tone ?? (["active", "verified", "sent", "delivered", "read", "booked", "completed", "connected", "granted"].includes(value)
    ? "success" : ["pending", "trial", "submitted", "pending_payment", "queued", "new"].includes(value)
      ? "warning" : ["failed", "suspended", "rejected", "cancelled", "withdrawn", "no_show"].includes(value) ? "destructive" : "muted");
  const cls = {
    success: "bg-success/10 text-success", warning: "bg-warning/10 text-warning", destructive: "bg-destructive/10 text-destructive",
    muted: "bg-muted text-muted-foreground", primary: "bg-primary/10 text-primary",
  }[t];
  return <Badge variant="outline" className={cn("border-transparent capitalize", cls)}>{value.replace(/_/g, " ")}</Badge>;
}

/** Labelled form field. Pass an input/select/textarea as children, or use `input` props shorthand. */
export function Field({ label, hint, id, children, ...input }: {
  label: string; hint?: string; id: string; children?: React.ReactNode;
} & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children ?? <Input id={id} name={id} {...input} />}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn("field", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn("field min-h-20", className)} {...props} />;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin", className)} aria-hidden />;
}

/** Async-aware submit button: disables while running. */
export function SubmitButton({ busy, children, ...props }: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button type="submit" disabled={busy || props.disabled} {...props}>
      {busy && <Spinner />}{children}
    </Button>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = "Confirm", destructive, onConfirm, requireText }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; confirmLabel?: string;
  destructive?: boolean; onConfirm: () => Promise<unknown> | void; requireText?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); setText(""); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {requireText && (
          <Field id="confirm-text" label={`Type "${requireText}" to confirm`} value={text} onChange={(e) => setText(e.target.value)} />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy || (!!requireText && text !== requireText)}
            onClick={async () => {
              setBusy(true);
              try { await onConfirm(); onOpenChange(false); } catch { /* toast already shown */ } finally { setBusy(false); }
            }}
          >
            {busy && <Spinner />}{confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Lightweight responsive table. */
export function DataTable<T>({ rows, columns, rowKey, onRowClick }: {
  rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void;
  columns: { header: string; cell: (r: T) => React.ReactNode; className?: string }[];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>{columns.map((c) => <th key={c.header} scope="col" className={cn("px-3 py-2.5 font-medium whitespace-nowrap", c.className)}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={cn("border-b last:border-0", onRowClick && "cursor-pointer hover:bg-muted/40")}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === "Enter") onRowClick(r); } : undefined}
              tabIndex={onRowClick ? 0 : undefined}
            >
              {columns.map((c) => <td key={c.header} className={cn("px-3 py-2.5 align-middle", c.className)}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Read FormData entries as a plain string map. */
export function formValues(e: React.FormEvent<HTMLFormElement>): Record<string, string> {
  e.preventDefault();
  const out: Record<string, string> = {};
  new FormData(e.currentTarget).forEach((v, k) => { out[k] = String(v); });
  return out;
}
