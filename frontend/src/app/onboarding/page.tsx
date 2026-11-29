"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Logo, ThemeToggle } from "@/components/app/shell";
import { Field, Select, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { LANGUAGES, inr } from "@/lib/format";
import type { Course, Institute, Me } from "@/lib/types";
import { cn } from "@/lib/utils";

const STEPS = ["Institute profile", "Hours & languages", "Courses & batches", "Admission info", "Counsellors", "Go live"];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [inst, setInst] = useState<Institute | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [busy, setBusy] = useState(false);
  const [snippet, setSnippet] = useState("");
  const [checking, setChecking] = useState(true);

  // Resume an unfinished onboarding unless the user explicitly asked for a new institute.
  useEffect(() => {
    const isNew = new URLSearchParams(window.location.search).get("new") === "1";
    void api<Me>("/me").then(async (me) => {
      const pending = me.memberships.find((m) => m.role === "owner" && !m.onboarding_completed);
      if (!isNew && pending) {
        setInst(await api<Institute>(`/institutes/${pending.institute_id}`));
        setStep(1);
      } else if (!isNew && me.memberships.some((m) => m.onboarding_completed || m.role === "counsellor")) {
        router.replace("/app");
        return;
      }
      setChecking(false);
    }).catch(() => setChecking(false));
  }, [router]);

  const base = inst ? `/institutes/${inst.id}` : "";
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch { /* api() already toasted */ } finally { setBusy(false); }
  };

  if (checking) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>;

  return (
    <div className="min-h-screen bg-gradient-to-b from-accent/50 to-background">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8"><Logo /><ThemeToggle /></header>
      <div className="mx-auto max-w-2xl px-4 pb-16">
        <ol className="mb-6 flex flex-wrap gap-2" aria-label="Onboarding progress">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined}
              className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
                i === step ? "border-primary bg-primary/10 text-primary" : i < step ? "text-success" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {s}
            </li>
          ))}
        </ol>

        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-7">
          {step === 0 && (
            <form className="space-y-4" onSubmit={(e) => {
              const v = formValues(e);
              void run(async () => {
                const created = await api<Institute>("/institutes", { body: {
                  name: v.name, contact_email: v.contact_email || null, contact_phone: v.contact_phone || null,
                  address: v.address || null, city: v.city || "Kolkata", website: v.website || null,
                } });
                try { localStorage.setItem("admitflow:institute", created.id); } catch { /* ignore */ }
                setInst(created);
                setStep(1);
              });
            }}>
              <h2 className="text-lg font-semibold">Tell us about your institute</h2>
              <Field id="name" label="Institute name" required minLength={2} maxLength={160} placeholder="e.g. Salt Lake Computer Academy" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="contact_phone" label="Business phone" type="tel" placeholder="+91 98300 00000" />
                <Field id="contact_email" label="Business email" type="email" />
              </div>
              <Field id="address" label="Address" placeholder="Street, area" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="city" label="City" defaultValue="Kolkata" />
                <Field id="website" label="Website" type="url" placeholder="https://" />
              </div>
              <SubmitButton busy={busy}>Continue</SubmitButton>
            </form>
          )}

          {step === 1 && inst && (
            <form className="space-y-4" onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              void run(async () => {
                await api(base, { method: "PATCH", body: {
                  languages: fd.getAll("languages").map(String),
                  business_hours: { "Mon–Sat": String(fd.get("weekday") || ""), Sunday: String(fd.get("sunday") || "") },
                  allowed_domains: String(fd.get("domains") || "").split(",").map((d) => d.trim()).filter(Boolean),
                } });
                setStep(2);
              });
            }}>
              <h2 className="text-lg font-semibold">Hours, languages and website</h2>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Languages your students use</legend>
                <div className="flex flex-wrap gap-3">
                  {Object.entries(LANGUAGES).map(([k, label]) => (
                    <label key={k} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="languages" value={k} defaultChecked={inst.languages.includes(k) || k === "en"} className="size-4 accent-primary" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="weekday" label="Mon–Sat hours" defaultValue="9:00 AM – 7:00 PM" />
                <Field id="sunday" label="Sunday" defaultValue="Closed" />
              </div>
              <Field id="domains" label="Website domains allowed to show the chatbot" placeholder="myinstitute.in, www.myinstitute.in"
                hint="Comma separated. The chat widget only works on these domains." defaultValue={inst.allowed_domains.join(", ")} />
              <div className="flex gap-2"><SubmitButton busy={busy}>Continue</SubmitButton></div>
            </form>
          )}

          {step === 2 && inst && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold">Add your courses</h2>
                <p className="text-sm text-muted-foreground">The AI only quotes fees and timings you enter here. Add at least one course.</p>
              </div>
              {courses.length > 0 && (
                <ul className="divide-y rounded-lg border">
                  {courses.map((c) => (
                    <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-muted-foreground">{inr(c.fee_amount)} · {c.duration || "—"}</span>
                    </li>
                  ))}
                </ul>
              )}
              <form className="space-y-4 rounded-lg border border-dashed p-4" onSubmit={(e) => {
                const form = e.currentTarget;
                const v = formValues(e);
                void run(async () => {
                  const c = await api<Course>(`${base}/courses`, { body: {
                    name: v.name, duration: v.duration, fee_amount: v.fee_amount ? Number(v.fee_amount) : null,
                    fee_notes: v.fee_notes, eligibility: v.eligibility, mode: v.mode,
                  } });
                  if (v.batch_name) {
                    await api(`${base}/courses/${c.id}/batches`, { body: {
                      name: v.batch_name, schedule: v.batch_schedule, start_date: v.batch_start || null,
                    } });
                  }
                  setCourses((cs) => [...cs, c]);
                  form.reset();
                  toast.success(`${c.name} added`);
                });
              }}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="name" label="Course name" required placeholder="Python Programming" />
                  <Field id="duration" label="Duration" placeholder="3 months" />
                  <Field id="fee_amount" label="Fee (₹)" type="number" min={0} step="1" placeholder="12000" />
                  <Field id="mode" label="Mode">
                    <Select id="mode" name="mode" defaultValue="offline">
                      <option value="offline">Offline</option><option value="online">Online</option><option value="hybrid">Hybrid</option>
                    </Select>
                  </Field>
                </div>
                <Field id="fee_notes" label="Fee notes" placeholder="EMI available in 3 instalments" />
                <Field id="eligibility" label="Eligibility" placeholder="Class 10 pass" />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="batch_name" label="Batch name (optional)" placeholder="Evening batch" />
                  <Field id="batch_schedule" label="Timing" placeholder="Mon/Wed/Fri 6–8 PM" />
                  <Field id="batch_start" label="Starts" type="date" />
                </div>
                <SubmitButton busy={busy} variant="outline">Add course</SubmitButton>
              </form>
              <div className="flex gap-2">
                <Button onClick={() => setStep(3)} disabled={!courses.length}>Continue</Button>
                <Button variant="ghost" onClick={() => setStep(3)}>Skip for now</Button>
              </div>
            </div>
          )}

          {step === 3 && inst && (
            <form className="space-y-4" onSubmit={(e) => {
              const v = formValues(e);
              void run(async () => {
                const docs = [
                  { title: "Admission requirements", category: "admission", content: v.admission },
                  { title: "Refund policy", category: "refund", content: v.refund },
                  { title: "Frequently asked questions", category: "faq", content: v.faq },
                ].filter((d) => d.content.trim());
                for (const d of docs) await api(`${base}/knowledge`, { body: d });
                setStep(4);
              });
            }}>
              <h2 className="text-lg font-semibold">Admission information</h2>
              <p className="text-sm text-muted-foreground">This becomes the AI&apos;s approved knowledge. You can edit it anytime in Knowledge Base.</p>
              <Field id="admission" label="Admission requirements & process">
                <Textarea id="admission" name="admission" rows={4} placeholder="Documents needed, registration fee, how to enrol…" />
              </Field>
              <Field id="refund" label="Refund policy">
                <Textarea id="refund" name="refund" rows={3} placeholder="Refunds within 7 days of joining…" />
              </Field>
              <Field id="faq" label="Other FAQs (optional)">
                <Textarea id="faq" name="faq" rows={4} placeholder={"Q: Do you provide certificates?\nA: Yes, on completion."} />
              </Field>
              <SubmitButton busy={busy}>Continue</SubmitButton>
            </form>
          )}

          {step === 4 && inst && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">Invite counsellors</h2>
              <p className="text-sm text-muted-foreground">They&apos;ll get an email to set a password and see their assigned leads.</p>
              <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => {
                const form = e.currentTarget;
                const v = formValues(e);
                setBusy(true);
                api(`${base}/team`, { body: { email: v.email, full_name: v.full_name, role: "counsellor" }, quiet: true })
                  .then(() => { toast.success(`Invite sent to ${v.email}`); form.reset(); })
                  .catch((err: ApiError) => toast.error(err.status === 503
                    ? "Email invites aren't configured on the server yet — you can invite counsellors later from Team."
                    : err.message))
                  .finally(() => setBusy(false));
              }}>
                <Field id="full_name" label="Name" required />
                <Field id="email" label="Email" type="email" required />
                <SubmitButton busy={busy} variant="outline">Invite</SubmitButton>
              </form>
              <Button onClick={() => void run(async () => {
                await api(base, { method: "PATCH", body: { onboarding_completed: true } });
                const i = await api<{ widget: { snippet: string } }>(`${base}/integrations`);
                setSnippet(i.widget.snippet);
                setStep(5);
              })} disabled={busy}>Continue</Button>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">You&apos;re live 🎉</h2>
              <p className="text-sm text-muted-foreground">Paste this snippet before <code>&lt;/body&gt;</code> on your website to show the admission chatbot.</p>
              <div className="relative">
                <pre className="overflow-x-auto rounded-lg bg-muted p-3 pr-12 text-xs"><code>{snippet}</code></pre>
                <Button size="icon-sm" variant="ghost" className="absolute top-2 right-2" aria-label="Copy snippet"
                  onClick={() => { void navigator.clipboard.writeText(snippet); toast.success("Copied"); }}>
                  <Copy />
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">Connect WhatsApp anytime from Integrations.</p>
              <Button onClick={() => router.replace("/app")}>Go to dashboard</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
