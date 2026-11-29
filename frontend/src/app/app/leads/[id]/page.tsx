"use client";

import { ArrowLeft, MessageSquare, Pause, Play, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import {
  Async, ConfirmDialog, Field, Select, StageBadge, StatusBadge, SubmitButton, Textarea, formValues,
} from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { LANGUAGES, STAGES, STAGE_LABEL, fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Course, LeadDetail, TeamMember } from "@/lib/types";

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { base, isOwner, me } = useInstitute();
  const router = useRouter();
  const lead = useApi<LeadDetail>(`${base}/leads/${id}`);
  const team = useApi<TeamMember[]>(`${base}/team`);
  const courses = useApi<Course[]>(`${base}/courses`);
  const [erase, setErase] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const patch = async (body: Record<string, unknown>, msg = "Saved") => {
    await api(`${base}/leads/${id}`, { method: "PATCH", body });
    toast.success(msg);
    await lead.reload(true);
  };

  return (
    <>
      <Link href="/app/leads" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All leads</Link>
      <Async state={lead}>
        {(l) => (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">{l.name || "Unnamed lead"}</h1>
                <p className="mt-1 text-sm text-muted-foreground">{[l.phone, l.email].filter(Boolean).join(" · ")} · added {fmtDate(l.created_at)} via <span className="capitalize">{l.source}</span></p>
                <div className="mt-2 flex flex-wrap gap-2"><StageBadge stage={l.stage} /><StatusBadge value={`consent ${l.consent_status}`} tone={l.consent_status === "granted" ? "success" : l.consent_status === "withdrawn" ? "destructive" : "muted"} />
                  {l.automation_paused && <StatusBadge value="automation paused" tone="warning" />}
                  {l.is_minor && <StatusBadge value={l.guardian_consent ? "minor · guardian consent" : "minor"} tone="warning" />}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void patch({ automation_paused: !l.automation_paused }, l.automation_paused ? "Automation resumed" : "Automation paused")}>
                  {l.automation_paused ? <><Play /> Resume automation</> : <><Pause /> Pause automation</>}
                </Button>
                <Button variant="outline" onClick={() => setConsentOpen(true)}><ShieldCheck /> Record consent</Button>
                {isOwner && <Button variant="destructive" onClick={() => setErase(true)}><Trash2 /> Erase</Button>}
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-4 lg:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-sm">Pipeline & ownership</CardTitle></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    <Field id="stage" label="Stage">
                      <Select id="stage" value={l.stage} onChange={(e) => void patch({ stage: e.target.value }, `Moved to ${STAGE_LABEL[e.target.value as keyof typeof STAGE_LABEL]}`)}>
                        {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                      </Select>
                    </Field>
                    <Field id="assigned" label="Assigned counsellor">
                      <Select id="assigned" value={l.assigned_to ?? ""} disabled={!isOwner && !!l.assigned_to}
                        onChange={async (e) => {
                          await api(`${base}/leads/${id}/assign`, { body: { user_id: e.target.value || null } });
                          toast.success("Assignment updated");
                          void lead.reload(true);
                        }}>
                        <option value="">Unassigned</option>
                        {(team.data ?? []).filter((m) => m.is_active && (isOwner || m.user_id === me.id)).map((m) => (
                          <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}</option>
                        ))}
                      </Select>
                    </Field>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-sm">Details</CardTitle></CardHeader>
                  <CardContent>
                    <form key={l.id + l.created_at} className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
                      const v = formValues(e);
                      setBusy(true);
                      patch({
                        name: v.name, email: v.email || null, phone: v.phone || null, preferred_language: v.preferred_language,
                        interested_course_id: v.course || null,
                        next_followup_at: v.next_followup_at ? new Date(`${v.next_followup_at}:00+05:30`).toISOString() : null,
                        is_minor: v.is_minor === "on", guardian_consent: v.guardian_consent === "on",
                        lost_reason: v.lost_reason || null,
                      }).catch(() => null).finally(() => setBusy(false));
                    }}>
                      <Field id="name" label="Name" defaultValue={l.name ?? ""} required />
                      <Field id="phone" label="Mobile" defaultValue={l.phone ?? ""} />
                      <Field id="email" label="Email" type="email" defaultValue={l.email ?? ""} />
                      <Field id="preferred_language" label="Preferred language">
                        <Select id="preferred_language" name="preferred_language" defaultValue={l.preferred_language}>
                          {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </Select>
                      </Field>
                      <Field id="course" label="Interested course">
                        <Select id="course" name="course" defaultValue={l.interested_course_id ?? ""}>
                          <option value="">{l.interested_course_text ? `Mentioned: ${l.interested_course_text}` : "Not set"}</option>
                          {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      </Field>
                      <Field id="next_followup_at" label="Next follow-up (IST)" type="datetime-local"
                        defaultValue={l.next_followup_at ? new Date(new Date(l.next_followup_at).getTime() + 330 * 60000).toISOString().slice(0, 16) : ""} />
                      <Field id="lost_reason" label="Lost reason" defaultValue={l.lost_reason ?? ""} />
                      <div className="flex flex-col justify-end gap-2 text-sm">
                        <label className="flex items-center gap-2"><input type="checkbox" name="is_minor" defaultChecked={!!l.is_minor} className="size-4 accent-primary" /> Under 18</label>
                        <label className="flex items-center gap-2"><input type="checkbox" name="guardian_consent" defaultChecked={l.guardian_consent} className="size-4 accent-primary" /> Guardian consent obtained</label>
                      </div>
                      <div className="sm:col-span-2"><SubmitButton busy={busy}>Save details</SubmitButton></div>
                    </form>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-sm">Internal notes</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    <form className="space-y-2" onSubmit={(e) => {
                      const form = e.currentTarget;
                      const v = formValues(e);
                      void api(`${base}/leads/${id}/notes`, { body: { body: v.body } }).then(() => { form.reset(); void lead.reload(true); });
                    }}>
                      <label htmlFor="note" className="sr-only">Add note</label>
                      <Textarea id="note" name="body" required maxLength={5000} placeholder="Add a private note for your team…" />
                      <Button type="submit" size="sm">Add note</Button>
                    </form>
                    {l.notes.length === 0 ? <p className="text-sm text-muted-foreground">No notes yet.</p> : (
                      <ul className="space-y-2">
                        {l.notes.map((n) => (
                          <li key={n.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                            <p className="whitespace-pre-wrap">{n.body}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{n.author_name || "Team"} · {fmtDate(n.created_at)}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-4">
                <SideCard title="Conversations" empty="No conversations." items={l.conversations.map((c) => (
                  <Link key={c.id} href={`/app/conversations?id=${c.id}`} className="flex items-center justify-between text-sm hover:underline">
                    <span className="flex items-center gap-2 capitalize"><MessageSquare className="size-4 text-primary" />{c.channel} · {c.handler}</span>
                    <span className="text-xs text-muted-foreground">{fmtDate(c.last_message_at)}</span>
                  </Link>
                ))} />
                <SideCard title="Appointments" empty="No bookings." items={l.appointments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span className="capitalize">{a.kind}<span className="block text-xs text-muted-foreground">{fmtDate(a.starts_at)}</span></span>
                    <StatusBadge value={a.status} />
                  </div>
                ))} />
                <SideCard title="Follow-ups" empty="None scheduled (requires consent)." items={l.followups.map((f) => (
                  <div key={f.id} className="text-sm">
                    <div className="flex items-center justify-between"><span>{f.rule_name}</span><StatusBadge value={f.status} /></div>
                    <p className="text-xs text-muted-foreground">{fmtDate(f.sent_at || f.scheduled_at)}{f.last_error ? ` · ${f.last_error}` : ""}</p>
                  </div>
                ))} />
                <SideCard title="Consent history" empty="No consent recorded." items={l.consent_history.map((c, i) => (
                  <div key={i} className="text-sm">
                    <div className="flex items-center justify-between"><span className="capitalize">{c.action.replace("_", "-")} · {c.channel}</span><span className="text-xs text-muted-foreground">{fmtDate(c.created_at)}</span></div>
                    <p className="text-xs text-muted-foreground">{c.source}{c.evidence ? ` — ${c.evidence}` : ""}</p>
                  </div>
                ))} />
                <SideCard title="Assignment history" empty="Never assigned." items={l.assignments.map((a, i) => (
                  <p key={i} className="text-sm">{a.assigned_name || "Unassigned"} <span className="text-xs text-muted-foreground">by {a.by_name || "—"} · {fmtDate(a.created_at)}</span></p>
                ))} />
              </div>
            </div>

            <Dialog open={consentOpen} onOpenChange={setConsentOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Record consent</DialogTitle>
                  <DialogDescription>Record consent obtained outside the chat (call, visit, form). Evidence is stored in the audit trail.</DialogDescription>
                </DialogHeader>
                <form className="space-y-3" onSubmit={(e) => {
                  const v = formValues(e);
                  void api(`${base}/leads/${id}/consent`, { body: { action: v.action, evidence: v.evidence } }).then(() => {
                    toast.success("Consent recorded"); setConsentOpen(false); void lead.reload(true);
                  });
                }}>
                  <Field id="action" label="Action">
                    <Select id="action" name="action" defaultValue="opt_in">
                      <option value="opt_in">Opted in to follow-ups</option>
                      <option value="opt_out">Opted out</option>
                    </Select>
                  </Field>
                  <Field id="evidence" label="Evidence" required minLength={3} maxLength={300} placeholder="Verbal consent on call, 12 Dec 4 PM" />
                  <Button type="submit" className="w-full">Save</Button>
                </form>
              </DialogContent>
            </Dialog>

            <ConfirmDialog open={erase} onOpenChange={setErase} destructive confirmLabel="Erase permanently"
              title="Erase this lead?" requireText="ERASE"
              description="Deletes the lead, notes, appointments, consent records and all conversation messages. Use this for data-deletion requests. This cannot be undone."
              onConfirm={async () => { await api(`${base}/leads/${id}`, { method: "DELETE" }); toast.success("Lead erased"); router.replace("/app/leads"); }} />
          </div>
        )}
      </Async>
    </>
  );
}

function SideCard({ title, items, empty }: { title: string; items: React.ReactNode[]; empty: string }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3">{items.length ? items : <p className="text-sm text-muted-foreground">{empty}</p>}</CardContent>
    </Card>
  );
}
