"use client";

import { Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, DataTable, EmptyState, Field, PageHeader, Select, StatusBadge, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { FollowupJob, FollowupRule } from "@/lib/types";

export default function AutomationsPage() {
  const { base, isOwner } = useInstitute();
  const rules = useApi<FollowupRule[]>(`${base}/followup-rules`);
  const jobs = useApi<FollowupJob[]>(`${base}/followup-jobs?limit=100`);
  const [editing, setEditing] = useState<FollowupRule | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const current = editing && editing !== "new" ? editing : null;

  return (
    <>
      <PageHeader title="Automations" description="Consent-based follow-up sequences. Day offsets count from when the lead was created."
        actions={isOwner && <Button onClick={() => setEditing("new")}><Plus /> Add step</Button>} />

      <Card className="mb-6 border-primary/20 bg-primary/5 py-0">
        <CardContent className="flex gap-3 p-4 text-sm">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="space-y-1 text-muted-foreground">
            <p><b className="text-foreground">Follow-ups only go to leads who opted in.</b> They stop automatically when a student opts out (STOP), is marked admission confirmed or lost, is paused by a counsellor, is a minor without guardian consent, or the step limit is reached.</p>
            <p>Outside WhatsApp&apos;s 24-hour window Meta requires an <b className="text-foreground">approved template</b> — set its name on the step, or the message is skipped.</p>
          </div>
        </CardContent>
      </Card>

      <Async state={rules} empty={(d) => d.length ? null : <EmptyState title="No follow-up steps" action={isOwner && <Button onClick={() => setEditing("new")}>Add step</Button>} />}>
        {(d) => (
          <ol className="relative space-y-3 border-l pl-5">
            {d.map((r) => (
              <li key={r.id} className="relative">
                <span className="absolute top-3 -left-[27px] grid size-3 place-items-center rounded-full bg-primary ring-4 ring-background" aria-hidden />
                <Card className="py-0">
                  <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                    <div className="w-16 shrink-0 text-sm font-semibold">Day {r.day_offset}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{r.name}</p>
                        <StatusBadge value={r.channel} tone="primary" />
                        {!r.is_active && <StatusBadge value="disabled" tone="muted" />}
                        {r.channel === "whatsapp" && (r.wa_template_name ? <StatusBadge value={`template: ${r.wa_template_name}`} tone="success" /> : <StatusBadge value="no template (in-window only)" tone="warning" />)}
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">{r.message_template}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{r.pending} pending · {r.sent} sent</p>
                    </div>
                    {isOwner && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={async () => {
                          await api(`${base}/followup-rules/${r.id}`, { method: "PATCH", body: { is_active: !r.is_active } });
                          void rules.reload(true);
                        }}>{r.is_active ? "Disable" : "Enable"}</Button>
                        <Button size="icon-sm" variant="ghost" aria-label="Edit step" onClick={() => setEditing(r)}><Pencil /></Button>
                        <Button size="icon-sm" variant="ghost" aria-label="Delete step" onClick={async () => {
                          await api(`${base}/followup-rules/${r.id}`, { method: "DELETE" }); toast.success("Step deleted"); void rules.reload(true);
                        }}><Trash2 /></Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        )}
      </Async>

      <h2 className="mt-8 mb-3 text-base font-semibold">Recent follow-up jobs</h2>
      <Async state={jobs} empty={(d) => d.length ? null : <EmptyState title="No jobs yet" description="Jobs are created when a lead opts in to follow-ups." />}>
        {(d) => (
          <DataTable rows={d} rowKey={(j) => j.id} columns={[
            { header: "Lead", cell: (j) => <Link className="font-medium hover:underline" href={`/app/leads/${j.lead_id}`}>{j.lead_name || "Lead"}</Link> },
            { header: "Step", cell: (j) => j.rule_name },
            { header: "Status", cell: (j) => <StatusBadge value={j.status} /> },
            { header: "Scheduled", cell: (j) => fmtDate(j.scheduled_at), className: "hidden sm:table-cell" },
            { header: "Note", cell: (j) => <span className="text-xs text-muted-foreground">{j.last_error || (j.sent_at ? `sent ${fmtDate(j.sent_at)}` : "")}</span>, className: "hidden md:table-cell" },
          ]} />
        )}
      </Async>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{current ? "Edit step" : "New follow-up step"}</DialogTitle>
            <DialogDescription>Placeholders: {"{name}"}, {"{course}"}, {"{institute}"}</DialogDescription>
          </DialogHeader>
          <form key={current?.id ?? "new"} className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            const body = { name: v.name, day_offset: Number(v.day_offset), message_template: v.message_template,
              wa_template_name: v.wa_template_name || null, ...(current ? {} : { channel: v.channel }) };
            setBusy(true);
            (current ? api(`${base}/followup-rules/${current.id}`, { method: "PATCH", body }) : api(`${base}/followup-rules`, { body }))
              .then(() => { toast.success("Saved"); setEditing(null); void rules.reload(true); }).catch(() => null).finally(() => setBusy(false));
          }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2"><Field id="name" label="Step name" required defaultValue={current?.name} /></div>
              <Field id="day_offset" label="Day" type="number" min={0} max={60} required defaultValue={current?.day_offset ?? 1} />
            </div>
            {!current && (
              <Field id="channel" label="Channel">
                <Select id="channel" name="channel" defaultValue="whatsapp"><option value="whatsapp">WhatsApp</option><option value="email">Email</option></Select>
              </Field>
            )}
            <Field id="message_template" label="Message">
              <Textarea id="message_template" name="message_template" required maxLength={1000} rows={4} defaultValue={current?.message_template} />
            </Field>
            <Field id="wa_template_name" label="Approved WhatsApp template name (optional)" pattern="[a-z0-9_]+" defaultValue={current?.wa_template_name ?? ""}
              hint="Lowercase name exactly as approved in Meta Business Manager. Body params: {{1}} = name, {{2}} = course." />
            <SubmitButton busy={busy} className="w-full">Save</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
