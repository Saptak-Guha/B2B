"use client";

import { FlaskConical, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, EmptyState, Field, PageHeader, Select, StatusBadge, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { KnowledgeDoc } from "@/lib/types";

const CATEGORIES: Record<string, string> = {
  course: "Course information", fees: "Fee structure", batch: "Batch schedules", faq: "FAQs", admission: "Admission requirements",
  refund: "Refund policy", contact: "Contact information", offer: "Approved offers", other: "Other",
};

export default function KnowledgePage() {
  const { base, isOwner } = useInstitute();
  const docs = useApi<KnowledgeDoc[]>(`${base}/knowledge`);
  const [editing, setEditing] = useState<KnowledgeDoc | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ chunks: string[]; courses: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = editing && editing !== "new" ? editing : null;

  return (
    <>
      <PageHeader title="Knowledge Base" description="Approved information the AI may use. Anything not here (or in Courses) the AI will not claim."
        actions={isOwner && <>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import knowledge CSV" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            const form = new FormData(); form.append("file", f);
            const r = await api<{ created: number; errors: unknown[] }>(`${base}/knowledge/import-csv`, { form });
            toast.success(`Imported ${r.created} entries${r.errors.length ? `, ${r.errors.length} rows skipped` : ""}`);
            void docs.reload();
          }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} title="Columns: title (or question), category, content (or answer)"><Upload /> Import CSV</Button>
          <Button onClick={() => setEditing("new")}><Plus /> Add entry</Button>
        </>} />

      <Card className="mb-6">
        <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><FlaskConical className="size-4 text-primary" /> Test what the AI sees</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form className="flex gap-2" onSubmit={(e) => {
            const v = formValues(e);
            setTesting(true);
            api<{ chunks: string[]; courses: string }>(`${base}/knowledge/search`, { body: { question: v.question } })
              .then(setTest).catch(() => null).finally(() => setTesting(false));
          }}>
            <label htmlFor="question" className="sr-only">Student question</label>
            <Input id="question" name="question" required minLength={2} placeholder="e.g. Is there a refund if I leave after a week?" />
            <SubmitButton busy={testing} variant="outline">Test</SubmitButton>
          </form>
          {test && (
            <div className="space-y-2 text-sm">
              <p className="font-medium">Matching knowledge ({test.chunks.length})</p>
              {test.chunks.length === 0 ? <p className="text-muted-foreground">No matching entries — the AI would say it lacks verified information and offer a counsellor.</p>
                : test.chunks.map((c, i) => <pre key={i} className="rounded-lg bg-muted p-2 text-xs whitespace-pre-wrap">{c}</pre>)}
              <details><summary className="cursor-pointer text-muted-foreground">Course catalogue sent with every answer</summary>
                <pre className="mt-2 rounded-lg bg-muted p-2 text-xs whitespace-pre-wrap">{test.courses || "(no courses)"}</pre></details>
            </div>
          )}
        </CardContent>
      </Card>

      <Async state={docs} empty={(d) => d.length ? null : <EmptyState title="No knowledge entries" description="Add FAQs, admission requirements, refund policy and approved offers."
        action={isOwner && <Button onClick={() => setEditing("new")}>Add entry</Button>} />}>
        {(d) => (
          <div className="space-y-6">
            {Object.entries(CATEGORIES).filter(([k]) => d.some((x) => x.category === k)).map(([k, label]) => (
              <section key={k}>
                <h2 className="mb-2 text-sm font-medium text-muted-foreground">{label}</h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {d.filter((x) => x.category === k).map((doc) => (
                    <Card key={doc.id} className="py-0">
                      <CardContent className="space-y-2 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium">{doc.title}</p>
                          <div className="flex items-center gap-1">
                            {!doc.is_published && <StatusBadge value="draft" tone="muted" />}
                            {doc.valid_until && <StatusBadge value={`until ${fmtDate(doc.valid_until, false)}`} tone={new Date(doc.valid_until) < new Date() ? "destructive" : "warning"} />}
                            {isOwner && <>
                              <Button size="icon-xs" variant="ghost" aria-label={`Edit ${doc.title}`} onClick={() => setEditing(doc)}><Pencil /></Button>
                              <Button size="icon-xs" variant="ghost" aria-label={`Delete ${doc.title}`} onClick={async () => {
                                await api(`${base}/knowledge/${doc.id}`, { method: "DELETE" }); toast.success("Deleted"); void docs.reload(true);
                              }}><Trash2 /></Button>
                            </>}
                          </div>
                        </div>
                        <p className="line-clamp-4 text-sm whitespace-pre-wrap text-muted-foreground">{doc.content}</p>
                        <p className="text-[11px] text-muted-foreground">{doc.source} · {doc.chunks} chunk{doc.chunks === 1 ? "" : "s"} · updated {fmtDate(doc.updated_at)}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </Async>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{current ? "Edit entry" : "New knowledge entry"}</DialogTitle></DialogHeader>
          <form key={current?.id ?? "new"} className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            const body = { title: v.title, category: v.category, content: v.content, is_published: v.is_published === "on", valid_until: v.valid_until || null };
            setBusy(true);
            (current ? api(`${base}/knowledge/${current.id}`, { method: "PATCH", body }) : api(`${base}/knowledge`, { body }))
              .then(() => { toast.success("Saved — the AI will use this immediately"); setEditing(null); void docs.reload(true); })
              .catch(() => null).finally(() => setBusy(false));
          }}>
            <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
              <Field id="title" label="Title / question" required minLength={2} maxLength={200} defaultValue={current?.title} />
              <Field id="category" label="Category">
                <Select id="category" name="category" defaultValue={current?.category ?? "faq"}>
                  {Object.entries(CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              </Field>
            </div>
            <Field id="content" label="Content / answer">
              <Textarea id="content" name="content" required rows={8} maxLength={50000} defaultValue={current?.content} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="valid_until" label="Valid until (for offers)" type="date" defaultValue={current?.valid_until ?? ""} />
              <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="is_published" defaultChecked={current?.is_published ?? true} className="size-4 accent-primary" /> Published (AI can use it)</label>
            </div>
            <SubmitButton busy={busy} className="w-full">Save</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
