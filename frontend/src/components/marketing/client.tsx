"use client";

import { useEffect, useState } from "react";
import { Field, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { API_URL, api } from "@/lib/api";

export function DemoRequestForm() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <div role="status" className="rounded-2xl border bg-card p-8 text-center">
        <p className="text-lg font-semibold">Thank you! 🙏</p>
        <p className="mt-2 text-sm text-muted-foreground">We&apos;ll call you within one working day to schedule your free demo.</p>
      </div>
    );
  }
  return (
    <form className="grid gap-4 rounded-2xl border bg-card p-6 shadow-sm sm:grid-cols-2" onSubmit={(e) => {
      const v = formValues(e);
      setBusy(true);
      api("/public/demo-requests", { auth: false, body: {
        name: v.name, institute_name: v.institute_name, phone: v.phone, email: v.email || null, city: v.city || null,
        message: v.message || null, website: v.website || null,
      } }).then(() => setDone(true)).catch(() => null).finally(() => setBusy(false));
    }}>
      <Field id="name" label="Your name" required minLength={2} autoComplete="name" />
      <Field id="institute_name" label="Institute name" required minLength={2} />
      <Field id="phone" label="Mobile / WhatsApp" type="tel" required autoComplete="tel" />
      <Field id="email" label="Email (optional)" type="email" autoComplete="email" />
      <Field id="city" label="City" defaultValue="Kolkata" />
      {/* honeypot — hidden from humans and assistive tech */}
      <div aria-hidden="true" className="absolute -left-[9999px]"><label htmlFor="website">Website</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
      <div className="sm:col-span-2">
        <Field id="message" label="What would you like to see? (optional)"><Textarea id="message" name="message" maxLength={1000} rows={3} /></Field>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">We use these details only to contact you about the demo. See our <a href="/privacy" className="underline">Privacy Policy</a>.</p>
      <div className="sm:col-span-2"><SubmitButton busy={busy} className="w-full sm:w-auto" size="lg">Book a Free Demo</SubmitButton></div>
    </form>
  );
}

/** Loads the real widget when NEXT_PUBLIC_DEMO_WIDGET_KEY is set (a demo institute). */
export function LiveDemoWidget() {
  const key = process.env.NEXT_PUBLIC_DEMO_WIDGET_KEY;
  useEffect(() => {
    if (!key) return;
    const s = document.createElement("script");
    s.src = `${API_URL}/widget.js`;
    s.dataset.key = key;
    s.async = true;
    document.body.appendChild(s);
    return () => { s.remove(); document.getElementById("admitflow-widget")?.remove(); };
  }, [key]);
  if (!key) return null;
  return <p className="mt-4 text-center text-sm text-muted-foreground">💬 Our live demo assistant is in the bottom-right corner — ask it about the demo institute&apos;s courses.</p>;
}
