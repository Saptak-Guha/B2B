"use client";

import { CalendarPlus, CalendarRange, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, EmptyState, Field, PageHeader, Select, StatusBadge, SubmitButton, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmtDate, fmtDay, fmtTime, isoDay } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Appointment, Course, Lead, Slot, TeamMember } from "@/lib/types";

const ist = (date: string, time: string) => `${date}T${time}:00+05:30`;

function groupByDay<T extends { starts_at: string }>(rows: T[]) {
  const out: [string, T[]][] = [];
  for (const r of rows) {
    const d = fmtDay(r.starts_at);
    const last = out[out.length - 1];
    if (last && last[0] === d) last[1].push(r); else out.push([d, [r]]);
  }
  return out;
}

export default function AppointmentsPage() {
  const { base, isOwner, me } = useInstitute();
  // computed once per mount (render must stay pure)
  const [dates] = useState(() => {
    const t = Date.now();
    return { fromHour: new Date(t).toISOString().slice(0, 13) + ":00:00Z", today: isoDay(new Date(t)), later: isoDay(new Date(t + 13 * 86400000)) };
  });
  const appts = useApi<Appointment[]>(`${base}/appointments?date_from=${encodeURIComponent(dates.fromHour)}`);
  const slots = useApi<Slot[]>(`${base}/slots`);
  const team = useApi<TeamMember[]>(`${base}/team`);
  const courses = useApi<Course[]>(`${base}/courses`);
  const [dialog, setDialog] = useState<null | "slot" | "bulk" | "book">(null);
  const [reschedule, setReschedule] = useState<Appointment | null>(null);
  const [busy, setBusy] = useState(false);
  const reloadAll = () => { void appts.reload(true); void slots.reload(true); };
  const counsellors = (team.data ?? []).filter((m) => m.is_active && (isOwner || m.user_id === me.id));
  const openSlots = (slots.data ?? []).filter((s) => s.booked < s.capacity && Date.parse(s.starts_at) > Date.parse(dates.fromHour));

  const slotFields = (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="kind" label="Type">
          <Select id="kind" name="kind" defaultValue="demo"><option value="demo">Demo class</option><option value="counselling">Counselling</option></Select>
        </Field>
        <Field id="capacity" label="Capacity" type="number" min={1} max={500} defaultValue={1} required />
        <Field id="counsellor_id" label="Counsellor">
          <Select id="counsellor_id" name="counsellor_id" defaultValue={isOwner ? "" : me.id}>
            {isOwner && <option value="">Any / not assigned</option>}
            {counsellors.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}</option>)}
          </Select>
        </Field>
        <Field id="course_id" label="Course">
          <Select id="course_id" name="course_id" defaultValue="">
            <option value="">Any course</option>
            {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>
    </>
  );

  async function setStatus(a: Appointment, status: string) {
    await api(`${base}/appointments/${a.id}/status`, { body: { status } });
    toast.success(`Marked ${status.replace("_", " ")}`);
    reloadAll();
  }

  return (
    <>
      <PageHeader title="Appointments" description="Demo classes and counselling sessions. Times shown in IST."
        actions={<>
          <Button variant="outline" onClick={() => setDialog("bulk")}><CalendarRange /> Generate slots</Button>
          <Button variant="outline" onClick={() => setDialog("slot")}><Plus /> Add slot</Button>
          <Button onClick={() => setDialog("book")}><CalendarPlus /> Book for lead</Button>
        </>} />
      <Tabs defaultValue="appointments">
        <TabsList><TabsTrigger value="appointments">Upcoming bookings</TabsTrigger><TabsTrigger value="slots">Availability</TabsTrigger></TabsList>
        <TabsContent value="appointments" className="mt-4">
          <Async state={appts} empty={(d) => d.length ? null : <EmptyState title="No upcoming bookings" description="Students can book open slots from the website chat; you can also book on their behalf." />}>
            {(d) => (
              <div className="space-y-5">
                {groupByDay(d).map(([day, rows]) => (
                  <section key={day}>
                    <h2 className="mb-2 text-sm font-medium text-muted-foreground">{day}</h2>
                    <div className="space-y-2">
                      {rows.map((a) => (
                        <Card key={a.id} className="py-0">
                          <CardContent className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                            <div className="w-28 text-sm font-semibold tabular-nums">{fmtTime(a.starts_at)} – {fmtTime(a.ends_at)}</div>
                            <div className="min-w-0 flex-1">
                              <p className="font-medium">{a.lead_name || "Student"} <span className="text-xs font-normal text-muted-foreground">{a.lead_phone}</span></p>
                              <p className="text-xs capitalize text-muted-foreground">{a.kind}{a.course_name ? ` · ${a.course_name}` : ""}{a.counsellor_name ? ` · ${a.counsellor_name}` : ""} · via {a.booked_via}</p>
                            </div>
                            <StatusBadge value={a.status} />
                            {a.status === "booked" && (
                              <div className="flex flex-wrap gap-1">
                                <Button size="sm" variant="outline" onClick={() => void setStatus(a, "completed")}>Completed</Button>
                                <Button size="sm" variant="ghost" onClick={() => void setStatus(a, "no_show")}>No-show</Button>
                                <Button size="sm" variant="ghost" onClick={() => setReschedule(a)}>Reschedule</Button>
                                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void setStatus(a, "cancelled")}>Cancel</Button>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </Async>
        </TabsContent>
        <TabsContent value="slots" className="mt-4">
          <Async state={slots} empty={(d) => d.length ? null : <EmptyState title="No availability yet" description="Generate slots so students can book demos and counselling from the chatbot." action={<Button onClick={() => setDialog("bulk")}>Generate slots</Button>} />}>
            {(d) => (
              <div className="space-y-5">
                {groupByDay(d).map(([day, rows]) => (
                  <section key={day}>
                    <h2 className="mb-2 text-sm font-medium text-muted-foreground">{day}</h2>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {rows.map((s) => (
                        <div key={s.id} className="flex items-center justify-between rounded-lg border bg-card p-3 text-sm">
                          <div>
                            <p className="font-medium tabular-nums">{fmtTime(s.starts_at)} – {fmtTime(s.ends_at)}</p>
                            <p className="text-xs capitalize text-muted-foreground">{s.kind}{s.course_name ? ` · ${s.course_name}` : ""}{s.counsellor_name ? ` · ${s.counsellor_name}` : ""}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs tabular-nums text-muted-foreground">{s.booked}/{s.capacity}</span>
                            <Button size="icon-xs" variant="ghost" aria-label="Remove slot" onClick={async () => {
                              await api(`${base}/slots/${s.id}`, { method: "DELETE" }); toast.success("Slot removed"); reloadAll();
                            }}><Trash2 /></Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </Async>
        </TabsContent>
      </Tabs>

      <Dialog open={dialog === "slot"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Add a slot</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            setBusy(true);
            api(`${base}/slots`, { body: {
              kind: v.kind, capacity: Number(v.capacity), counsellor_id: v.counsellor_id || null, course_id: v.course_id || null,
              starts_at: ist(v.date, v.start), ends_at: ist(v.date, v.end),
            } }).then(() => { toast.success("Slot added"); setDialog(null); reloadAll(); }).catch(() => null).finally(() => setBusy(false));
          }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="date" label="Date" type="date" required min={dates.today} defaultValue={dates.today} />
              <Field id="start" label="Start" type="time" required defaultValue="11:00" />
              <Field id="end" label="End" type="time" required defaultValue="12:00" />
            </div>
            {slotFields}
            <SubmitButton busy={busy} className="w-full">Add slot</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "bulk"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Generate recurring slots</DialogTitle>
            <DialogDescription>Creates back-to-back slots on the chosen weekdays (max 62 days). Overlaps for the same counsellor are skipped.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const g = (k: string) => String(fd.get(k) || "");
            setBusy(true);
            api<{ created: number; skipped_overlaps: number }>(`${base}/slots/bulk`, { body: {
              kind: g("kind"), capacity: Number(g("capacity")), counsellor_id: g("counsellor_id") || null, course_id: g("course_id") || null,
              date_from: g("date_from"), date_to: g("date_to"), weekdays: fd.getAll("weekdays").map(Number),
              start_time: g("start_time"), end_time: g("end_time"), duration_minutes: Number(g("duration_minutes")),
            } }).then((r) => { toast.success(`Created ${r.created} slots${r.skipped_overlaps ? `, ${r.skipped_overlaps} overlaps skipped` : ""}`); setDialog(null); reloadAll(); })
              .catch(() => null).finally(() => setBusy(false));
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="date_from" label="From" type="date" required defaultValue={dates.today} />
              <Field id="date_to" label="To" type="date" required defaultValue={dates.later} />
              <Field id="start_time" label="Daily start" type="time" required defaultValue="10:00" />
              <Field id="end_time" label="Daily end" type="time" required defaultValue="18:00" />
              <Field id="duration_minutes" label="Slot length (min)" type="number" min={10} max={480} defaultValue={30} required />
            </div>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Weekdays</legend>
              <div className="flex flex-wrap gap-3 text-sm">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
                  <label key={d} className="flex items-center gap-1.5"><input type="checkbox" name="weekdays" value={i} defaultChecked={i < 6} className="size-4 accent-primary" />{d}</label>
                ))}
              </div>
            </fieldset>
            {slotFields}
            <SubmitButton busy={busy} className="w-full">Generate</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>

      <BookDialog open={dialog === "book"} onClose={() => setDialog(null)} slots={openSlots} onBooked={reloadAll} />

      <Dialog open={!!reschedule} onOpenChange={(o) => !o && setReschedule(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reschedule {reschedule?.lead_name}</DialogTitle><DialogDescription>Currently {reschedule && fmtDate(reschedule.starts_at)}</DialogDescription></DialogHeader>
          {openSlots.length === 0 ? <p className="text-sm text-muted-foreground">No open slots. Add availability first.</p> : (
            <ul className="max-h-80 space-y-1 overflow-y-auto">
              {openSlots.filter((s) => s.id !== reschedule?.slot_id).map((s) => (
                <li key={s.id}>
                  <button className="w-full rounded-lg border p-2 text-left text-sm hover:bg-muted" onClick={async () => {
                    await api(`${base}/appointments/${reschedule!.id}/reschedule`, { body: { slot_id: s.id } });
                    toast.success("Rescheduled"); setReschedule(null); reloadAll();
                  }}>
                    <span className="capitalize">{s.kind}</span> · {fmtDate(s.starts_at)} <span className="text-xs text-muted-foreground">({s.capacity - s.booked} left)</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function BookDialog({ open, onClose, slots, onBooked }: { open: boolean; onClose: () => void; slots: Slot[]; onBooked: () => void }) {
  const { base } = useInstitute();
  const [q, setQ] = useState("");
  const [lead, setLead] = useState<Lead | null>(null);
  const results = useApi<{ items: Lead[] }>(open && q.trim().length > 1 ? `${base}/leads?limit=8&q=${encodeURIComponent(q.trim())}` : null);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); setLead(null); setQ(""); } }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Book for a lead</DialogTitle></DialogHeader>
        {!lead ? (
          <div className="space-y-2">
            <label htmlFor="lead-search" className="text-sm font-medium">Find lead</label>
            <Input id="lead-search" placeholder="Name or phone" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            <ul className="space-y-1">
              {(results.data?.items ?? []).map((l) => (
                <li key={l.id}><button className="w-full rounded-lg p-2 text-left text-sm hover:bg-muted" onClick={() => setLead(l)}>{l.name || "Unnamed"} <span className="text-xs text-muted-foreground">{l.phone}</span></button></li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm">Booking for <b>{lead.name}</b> <button className="text-xs text-primary underline" onClick={() => setLead(null)}>change</button></p>
            {slots.length === 0 ? <p className="text-sm text-muted-foreground">No open slots.</p> : (
              <ul className="max-h-80 space-y-1 overflow-y-auto">
                {slots.map((s) => (
                  <li key={s.id}>
                    <button className="w-full rounded-lg border p-2 text-left text-sm hover:bg-muted" onClick={async () => {
                      await api(`${base}/appointments`, { body: { slot_id: s.id, lead_id: lead.id } });
                      toast.success("Booked"); onBooked(); onClose(); setLead(null); setQ("");
                    }}>
                      <span className="capitalize">{s.kind}</span> · {fmtDate(s.starts_at)}{s.course_name ? ` · ${s.course_name}` : ""} <span className="text-xs text-muted-foreground">({s.capacity - s.booked} left)</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
