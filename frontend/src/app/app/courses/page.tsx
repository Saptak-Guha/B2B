"use client";

import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, ConfirmDialog, EmptyState, Field, PageHeader, Select, StatusBadge, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fmtDate, inr } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Course } from "@/lib/types";

export default function CoursesPage() {
  const { base, isOwner } = useInstitute();
  const courses = useApi<Course[]>(`${base}/courses`);
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  const [batchFor, setBatchFor] = useState<Course | null>(null);
  const [deleting, setDeleting] = useState<Course | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const current = editing && editing !== "new" ? editing : null;
  return (
    <>
      <PageHeader title="Courses" description="The AI only quotes fees, durations and batch timings published here."
        actions={isOwner && <>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import courses CSV" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            const form = new FormData(); form.append("file", f);
            const r = await api<{ created: number; errors: unknown[] }>(`${base}/courses/import-csv`, { form });
            toast.success(`Imported ${r.created} courses${r.errors.length ? `, ${r.errors.length} rows skipped` : ""}`);
            void courses.reload();
          }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} title="Columns: name, description, duration, fee_amount, fee_notes, eligibility, mode"><Upload /> Import CSV</Button>
          <Button onClick={() => setEditing("new")}><Plus /> Add course</Button>
        </>} />
      <Async state={courses} empty={(d) => d.length ? null : (
        <EmptyState title="No courses yet" description="Add your first course so the AI can answer fee and batch questions."
          action={isOwner && <Button onClick={() => setEditing("new")}><Plus /> Add course</Button>} />)}>
        {(d) => (
          <div className="grid gap-4 md:grid-cols-2">
            {d.map((c) => (
              <Card key={c.id}>
                <CardHeader className="flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{c.name}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">{inr(c.fee_amount)} · {c.duration || "Duration not set"} · <span className="capitalize">{c.mode}</span></p>
                  </div>
                  <div className="flex items-center gap-1">
                    {!c.is_active && <StatusBadge value="hidden" tone="muted" />}
                    {isOwner && <>
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><Trash2 /></Button>
                    </>}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {c.eligibility && <p><span className="text-muted-foreground">Eligibility:</span> {c.eligibility}</p>}
                  {c.fee_notes && <p><span className="text-muted-foreground">Fee notes:</span> {c.fee_notes}</p>}
                  {c.description && <p className="line-clamp-3 text-muted-foreground">{c.description}</p>}
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Batches</span>
                      {isOwner && <Button size="xs" variant="ghost" onClick={() => setBatchFor(c)}><Plus /> Batch</Button>}
                    </div>
                    {c.batches.length === 0 ? <p className="text-xs text-muted-foreground">No batches published.</p> : (
                      <ul className="divide-y rounded-lg border">
                        {c.batches.map((b) => (
                          <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                            <div><p className="font-medium">{b.name}</p><p className="text-xs text-muted-foreground">{b.schedule || "—"}{b.start_date ? ` · starts ${fmtDate(b.start_date, false)}` : ""}{b.seats_available !== null ? ` · ${b.seats_available} seats left` : ""}</p></div>
                            {isOwner && <Button size="icon-xs" variant="ghost" aria-label={`Delete batch ${b.name}`} onClick={async () => {
                              await api(`${base}/batches/${b.id}`, { method: "DELETE" }); toast.success("Batch removed"); void courses.reload(true);
                            }}><Trash2 /></Button>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </Async>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{current ? `Edit ${current.name}` : "Add course"}</DialogTitle></DialogHeader>
          <form key={current?.id ?? "new"} className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            const body = {
              name: v.name, description: v.description, duration: v.duration, fee_amount: v.fee_amount ? Number(v.fee_amount) : null,
              fee_notes: v.fee_notes, eligibility: v.eligibility, mode: v.mode, is_active: v.is_active === "on",
            };
            setBusy(true);
            (current ? api(`${base}/courses/${current.id}`, { method: "PATCH", body }) : api(`${base}/courses`, { body }))
              .then(() => { toast.success("Course saved"); setEditing(null); void courses.reload(true); })
              .catch(() => null).finally(() => setBusy(false));
          }}>
            <Field id="name" label="Course name" required defaultValue={current?.name} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="fee_amount" label="Fee (₹)" type="number" min={0} defaultValue={current?.fee_amount ?? ""} />
              <Field id="duration" label="Duration" defaultValue={current?.duration} />
              <Field id="mode" label="Mode">
                <Select id="mode" name="mode" defaultValue={current?.mode ?? "offline"}>
                  <option value="offline">Offline</option><option value="online">Online</option><option value="hybrid">Hybrid</option>
                </Select>
              </Field>
            </div>
            <Field id="fee_notes" label="Fee notes" defaultValue={current?.fee_notes} placeholder="Instalments, inclusions…" />
            <Field id="eligibility" label="Eligibility" defaultValue={current?.eligibility} />
            <Field id="description" label="Description"><Textarea id="description" name="description" defaultValue={current?.description} rows={3} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={current?.is_active ?? true} className="size-4 accent-primary" /> Visible to students and AI</label>
            <SubmitButton busy={busy} className="w-full">Save course</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!batchFor} onOpenChange={(o) => !o && setBatchFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>New batch · {batchFor?.name}</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            void api(`${base}/courses/${batchFor!.id}/batches`, { body: {
              name: v.name, schedule: v.schedule, start_date: v.start_date || null,
              seats_total: v.seats_total ? Number(v.seats_total) : null, seats_available: v.seats_total ? Number(v.seats_total) : null,
            } }).then(() => { toast.success("Batch added"); setBatchFor(null); void courses.reload(true); });
          }}>
            <Field id="name" label="Batch name" required placeholder="Weekend batch" />
            <Field id="schedule" label="Timing" placeholder="Sat/Sun 10 AM – 1 PM" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="start_date" label="Start date" type="date" />
              <Field id="seats_total" label="Seats" type="number" min={0} />
            </div>
            <Button type="submit" className="w-full">Add batch</Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} destructive confirmLabel="Delete"
        title={`Delete ${deleting?.name}?`} description="Its batches are removed too. Leads keep their history. Consider hiding the course instead."
        onConfirm={async () => { await api(`${base}/courses/${deleting!.id}`, { method: "DELETE" }); toast.success("Course deleted"); void courses.reload(true); }} />
    </>
  );
}
