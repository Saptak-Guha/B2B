"use client";

import { Download, KanbanSquare, List, Plus, Search, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import {
  Async, DataTable, EmptyState, Field, PageHeader, Select, StageBadge, StatusBadge, SubmitButton, formValues,
} from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError, download } from "@/lib/api";
import { LANGUAGES, SOURCES, STAGES, STAGE_LABEL, relTime, type Stage } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Course, Lead } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function LeadsPage() {
  const { base, isOwner } = useInstitute();
  const router = useRouter();
  const [view, setView] = useState<"table" | "kanban">("table");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [source, setSource] = useState("");
  const [course, setCourse] = useState("");
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const courses = useApi<Course[]>(`${base}/courses`);

  const limit = view === "kanban" ? 500 : 50;
  const params = new URLSearchParams({ limit: String(limit), offset: String(view === "kanban" ? 0 : page * limit) });
  if (q.trim()) params.set("q", q.trim());
  if (stage && view === "table") params.set("stage", stage);
  if (source) params.set("source", source);
  if (course) params.set("course_id", course);
  const leads = useApi<{ items: Lead[]; total: number }>(`${base}/leads?${params}`);

  async function moveStage(id: string, to: Stage) {
    await api(`${base}/leads/${id}`, { method: "PATCH", body: { stage: to } });
    toast.success(`Moved to ${STAGE_LABEL[to]}`);
    void leads.reload(true);
  }

  async function importCsv(file: File) {
    const form = new FormData();
    form.append("file", file);
    const r = await api<{ created: number; duplicates_skipped: number; errors: { row: number; error: string }[] }>(
      `${base}/leads/import-csv`, { form });
    toast.success(`Imported ${r.created} leads · ${r.duplicates_skipped} duplicates skipped${r.errors.length ? ` · ${r.errors.length} rows with errors` : ""}`);
    void leads.reload();
  }

  return (
    <>
      <PageHeader title="Leads" description="Every enquiry from your website, WhatsApp and manual entry."
        actions={<>
          {isOwner && <>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import leads CSV"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f); e.target.value = ""; }} />
            <Button variant="outline" onClick={() => fileRef.current?.click()}><Upload /> Import CSV</Button>
            <Button variant="outline" onClick={() => void download(`${base}/leads/export.csv`, "leads.csv")}><Download /> Export</Button>
          </>}
          <Button onClick={() => setCreating(true)}><Plus /> New lead</Button>
        </>} />

      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search leads" placeholder="Search name, phone or email" className="pl-8" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {view === "table" && (
            <Select aria-label="Filter by stage" value={stage} onChange={(e) => { setStage(e.target.value); setPage(0); }} className="sm:w-44">
              <option value="">All stages</option>
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </Select>
          )}
          <Select aria-label="Filter by source" value={source} onChange={(e) => { setSource(e.target.value); setPage(0); }} className="sm:w-36">
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}
          </Select>
          <Select aria-label="Filter by course" value={course} onChange={(e) => { setCourse(e.target.value); setPage(0); }} className="sm:w-44">
            <option value="">All courses</option>
            {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <div className="flex rounded-lg border p-0.5" role="group" aria-label="View">
            <Button size="sm" variant={view === "table" ? "secondary" : "ghost"} aria-pressed={view === "table"} onClick={() => setView("table")}><List /> Table</Button>
            <Button size="sm" variant={view === "kanban" ? "secondary" : "ghost"} aria-pressed={view === "kanban"} onClick={() => setView("kanban")}><KanbanSquare /> Pipeline</Button>
          </div>
        </div>
      </div>

      <Async state={leads}
        empty={(d) => d.items.length === 0 ? (
          <EmptyState title={q || stage || source || course ? "No leads match these filters" : "No leads yet"}
            description="Leads appear automatically when students chat on your website or WhatsApp."
            action={<Button onClick={() => setCreating(true)}><Plus /> Add a lead</Button>} />
        ) : null}>
        {(d) => view === "table" ? (
          <>
            <DataTable rows={d.items} rowKey={(l) => l.id} onRowClick={(l) => router.push(`/app/leads/${l.id}`)} columns={[
              { header: "Name", cell: (l) => <div><p className="font-medium">{l.name || "Unnamed"}</p><p className="text-xs text-muted-foreground">{l.phone || l.email}</p></div> },
              { header: "Course", cell: (l) => l.course_name || l.interested_course_text || "—", className: "hidden md:table-cell" },
              { header: "Stage", cell: (l) => <StageBadge stage={l.stage} /> },
              { header: "Source", cell: (l) => <span className="capitalize">{l.source}</span>, className: "hidden sm:table-cell" },
              { header: "Assigned", cell: (l) => l.assigned_name || <span className="text-muted-foreground">Unassigned</span>, className: "hidden lg:table-cell" },
              { header: "Consent", cell: (l) => <StatusBadge value={l.consent_status} />, className: "hidden lg:table-cell" },
              { header: "Last activity", cell: (l) => relTime(l.last_interaction_at || l.created_at), className: "hidden md:table-cell text-muted-foreground" },
            ]} />
            <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
              <span>{d.total} lead{d.total === 1 ? "" : "s"}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                <Button size="sm" variant="outline" disabled={(page + 1) * limit >= d.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          </>
        ) : <Kanban leads={d.items} onMove={moveStage} />}
      </Async>

      <CreateLeadDialog base={base} open={creating} onOpenChange={setCreating} courses={courses.data ?? []}
        onCreated={(id) => router.push(`/app/leads/${id}`)} />
    </>
  );
}

function Kanban({ leads, onMove }: { leads: Lead[]; onMove: (id: string, to: Stage) => Promise<void> }) {
  const [over, setOver] = useState<Stage | null>(null);
  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {STAGES.map((s) => {
        const col = leads.filter((l) => l.stage === s);
        return (
          <section key={s} aria-label={STAGE_LABEL[s]}
            onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/plain"); if (id) void onMove(id, s); }}
            className={cn("flex w-64 shrink-0 flex-col rounded-xl border bg-muted/30 p-2", over === s && "ring-2 ring-primary")}>
            <header className="mb-2 flex items-center justify-between px-1 text-xs font-medium">
              <span>{STAGE_LABEL[s]}</span><span className="rounded-full bg-background px-2 py-0.5 tabular-nums">{col.length}</span>
            </header>
            <div className="flex min-h-24 flex-col gap-2">
              {col.map((l) => (
                <article key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", l.id)}
                  className="cursor-grab rounded-lg border bg-card p-2.5 text-sm shadow-xs active:cursor-grabbing">
                  <Link href={`/app/leads/${l.id}`} className="font-medium hover:underline">{l.name || l.phone || "Unnamed"}</Link>
                  <p className="truncate text-xs text-muted-foreground">{l.course_name || l.interested_course_text || "No course yet"}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] capitalize text-muted-foreground">{l.source} · {relTime(l.last_interaction_at || l.created_at)}</span>
                    <select aria-label={`Move ${l.name || "lead"} to stage`} className="h-6 max-w-24 rounded border bg-background text-[11px]"
                      value={l.stage} onChange={(e) => void onMove(l.id, e.target.value as Stage)}>
                      {STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}
                    </select>
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function CreateLeadDialog({ base, open, onOpenChange, courses, onCreated }: {
  base: string; open: boolean; onOpenChange: (o: boolean) => void; courses: Course[]; onCreated: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<{ id: string; name: string | null } | null>(null);
  const [consent, setConsent] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); setDup(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New lead</DialogTitle>
          <DialogDescription>Collect only what you need for the admission enquiry.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => {
          const v = formValues(e);
          setBusy(true);
          setDup(null);
          createLead(v).then((l) => { onOpenChange(false); onCreated(l.id); })
            .catch((err: ApiError) => {
              const existing = (err.detail as { existing?: { id: string; name: string | null } })?.existing;
              if (err.status === 409 && existing) setDup(existing);
              else toast.error(err.message);
            })
            .finally(() => setBusy(false));
        }}>
          <LeadFormFields courses={courses} consent={consent} setConsent={setConsent} />
          {dup && (
            <p role="alert" className="rounded-lg bg-warning/10 p-2 text-sm text-warning">
              A lead with this phone/email already exists: <Link className="font-medium underline" href={`/app/leads/${dup.id}`}>{dup.name || "open lead"}</Link>
            </p>
          )}
          <SubmitButton busy={busy} className="w-full">Create lead</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );

  function createLead(v: Record<string, string>) {
    return api<Lead>(`${base}/leads`, {
      quiet: true,
      body: {
        name: v.name, phone: v.phone || null, email: v.email || null, preferred_language: v.preferred_language,
        interested_course_id: v.course || null, source: "manual", consent, consent_evidence: consent ? v.evidence : null,
        is_minor: v.is_minor === "on" ? true : null,
      },
    });
  }
}

function LeadFormFields({ courses, consent, setConsent }: { courses: Course[]; consent: boolean; setConsent: (b: boolean) => void }) {
  return (
    <>
      <Field id="name" label="Full name" required maxLength={120} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="phone" label="Mobile" type="tel" placeholder="98xxxxxxxx" />
        <Field id="email" label="Email (optional)" type="email" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="course" label="Interested course">
          <Select id="course" name="course" defaultValue="">
            <option value="">Not sure yet</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field id="preferred_language" label="Language">
          <Select id="preferred_language" name="preferred_language" defaultValue="en">
            {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_minor" className="size-4 accent-primary" /> Student is under 18</label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-4 accent-primary" />
        Student consented to follow-up messages
      </label>
      {consent && <Field id="evidence" label="Consent evidence" required minLength={3} placeholder="Verbal consent on call, 12 Dec 4 PM" />}
    </>
  );
}
