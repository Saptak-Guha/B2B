"use client";

import { Download, KeyRound, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { ConfirmDialog, Field, PageHeader, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, download } from "@/lib/api";
import { LANGUAGES } from "@/lib/format";

export default function SettingsPage() {
  const { base, institute: i, reload } = useInstitute();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [rotate, setRotate] = useState(false);
  const [del, setDel] = useState(false);

  const save = (section: string, body: Record<string, unknown>) => {
    setBusy(section);
    api(base, { method: "PATCH", body }).then(async () => { toast.success("Settings saved"); await reload(); })
      .catch(() => null).finally(() => setBusy(null));
  };

  return (
    <>
      <PageHeader title="Settings" description="Institute profile, chatbot branding, AI behaviour and data controls." />
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Institute profile</CardTitle></CardHeader>
          <CardContent>
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const g = (k: string) => String(fd.get(k) || "").trim();
              save("profile", {
                name: g("name"), contact_email: g("contact_email") || null, contact_phone: g("contact_phone") || null,
                address: g("address") || null, city: g("city") || "Kolkata", website: g("website") || null,
                languages: fd.getAll("languages").map(String),
                business_hours: { "Mon–Sat": g("weekday"), Sunday: g("sunday") },
              });
            }}>
              <Field id="name" label="Institute name" defaultValue={i.name} required />
              <Field id="contact_phone" label="Business phone" defaultValue={i.contact_phone ?? ""} />
              <Field id="contact_email" label="Business email" type="email" defaultValue={i.contact_email ?? ""} />
              <Field id="website" label="Website" type="url" defaultValue={i.website ?? ""} />
              <Field id="address" label="Address" defaultValue={i.address ?? ""} />
              <Field id="city" label="City" defaultValue={i.city} />
              <Field id="weekday" label="Mon–Sat hours" defaultValue={i.business_hours?.["Mon–Sat"] ?? ""} />
              <Field id="sunday" label="Sunday hours" defaultValue={i.business_hours?.Sunday ?? ""} />
              <fieldset className="sm:col-span-2">
                <legend className="mb-1.5 text-sm font-medium">Languages</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {Object.entries(LANGUAGES).map(([k, l]) => (
                    <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="languages" value={k} defaultChecked={i.languages.includes(k)} className="size-4 accent-primary" />{l}</label>
                  ))}
                </div>
              </fieldset>
              <div className="sm:col-span-2"><SubmitButton busy={busy === "profile"}>Save profile</SubmitButton></div>
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Chatbot branding</CardTitle></CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(e) => {
                const v = formValues(e);
                save("brand", { widget_branding: { primary_color: v.primary_color, greeting: v.greeting, title: v.title } });
              }}>
                <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                  <Field id="title" label="Chat title" defaultValue={i.widget_branding.title ?? ""} placeholder={i.name} maxLength={60} />
                  <Field id="primary_color" label="Colour" type="color" className="h-9 w-16 p-1" defaultValue={i.widget_branding.primary_color ?? "#0F766E"} />
                </div>
                <Field id="greeting" label="Greeting message">
                  <Textarea id="greeting" name="greeting" maxLength={300} defaultValue={i.widget_branding.greeting ?? ""} />
                </Field>
                <SubmitButton busy={busy === "brand"}>Save branding</SubmitButton>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">AI assistant</CardTitle>
              <CardDescription>Extra guidance for tone or process. It cannot override safety rules (no invented fees, discounts or guarantees).</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(e) => {
                const v = formValues(e);
                save("ai", { ai_settings: { custom_instructions: v.custom_instructions, max_followups: Number(v.max_followups), model: i.ai_settings.model ?? null } });
              }}>
                <Field id="custom_instructions" label="Custom instructions">
                  <Textarea id="custom_instructions" name="custom_instructions" rows={5} maxLength={1500} defaultValue={i.ai_settings.custom_instructions ?? ""}
                    placeholder="e.g. Always mention that the first demo class is free. Address parents respectfully." />
                </Field>
                <Field id="max_followups" label="Maximum automated follow-ups per lead" type="number" min={0} max={10} defaultValue={i.ai_settings.max_followups ?? 4} />
                <SubmitButton busy={busy === "ai"}>Save AI settings</SubmitButton>
              </form>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Data & privacy</CardTitle>
            <CardDescription>Controls supporting India&apos;s Digital Personal Data Protection Act obligations.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => {
              const v = formValues(e);
              save("retention", { data_retention_days: Number(v.data_retention_days) });
            }}>
              <div className="flex-1"><Field id="data_retention_days" label="Delete conversation messages older than (days)" type="number" min={30} max={3650} defaultValue={i.data_retention_days} /></div>
              <SubmitButton busy={busy === "retention"} variant="outline" className="sm:mb-0">Save retention</SubmitButton>
            </form>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void download(`${base}/export`, `${i.slug}-export.json`).then(() => toast.success("Export downloaded"))}><Download /> Export all data (JSON)</Button>
              <Button variant="outline" onClick={() => setRotate(true)}><KeyRound /> Rotate widget key</Button>
              <Button variant="destructive" onClick={() => setDel(true)}><Trash2 /> Delete institute</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog open={rotate} onOpenChange={setRotate} confirmLabel="Rotate key" title="Rotate widget key?"
        description="The current website snippet stops working immediately. Update your website with the new snippet from Integrations."
        onConfirm={async () => { await api(`${base}/widget-key/rotate`, { method: "POST" }); toast.success("Widget key rotated"); await reload(); }} />
      <ConfirmDialog open={del} onOpenChange={setDel} destructive confirmLabel="Delete everything" requireText={i.name}
        title="Delete this institute permanently?"
        description="All leads, conversations, courses, appointments and settings are deleted. Export your data first. This cannot be undone."
        onConfirm={async () => {
          await api(base, { method: "DELETE", body: { confirm_name: i.name } });
          try { localStorage.removeItem("admitflow:institute"); } catch { /* ignore */ }
          toast.success("Institute deleted");
          router.replace("/onboarding");
        }} />
    </>
  );
}
