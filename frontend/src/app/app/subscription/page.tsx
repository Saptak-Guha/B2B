"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, DataTable, Field, PageHeader, Select, StatCard, StatusBadge, SubmitButton, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { fmtDate, inr } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Payment, Plan, Subscription } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SubState {
  subscription: Subscription | null; plan: Plan | null;
  usage: { ai_replies: number; wa_messages: number; tokens: number };
  overage: { wa_messages: number; amount: number }; payments: Payment[];
}

const FEATURE_LABEL: Record<string, string> = {
  website_chatbot: "Website chatbot", lead_capture: "Lead capture & CRM", basic_dashboard: "Dashboard", whatsapp: "WhatsApp AI assistant",
  multilingual: "Multilingual (EN/BN/HI/Hinglish/Banglish)", followups: "Automated follow-ups", appointments: "Appointment booking",
  advanced_analytics: "Advanced analytics", multi_branch: "Multiple branches", custom_integrations: "Custom integrations",
  advanced_reporting: "Advanced reporting", priority_support: "Priority support",
};

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="space-y-1 text-sm">
      <div className="flex justify-between"><span>{label}</span><span className="tabular-nums text-muted-foreground">{used.toLocaleString("en-IN")} / {limit ? limit.toLocaleString("en-IN") : "not included"}</span></div>
      <div className="h-2 rounded-full bg-muted"><div className={cn("h-2 rounded-full", pct > 90 ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export default function SubscriptionPage() {
  const { base, reload } = useInstitute();
  const sub = useApi<SubState>(`${base}/subscription`);
  const plans = useApi<Record<string, Plan>>("/plans");
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageHeader title="Subscription" description="Plans, usage and manual payment verification." />
      <Async state={sub}>
        {(d) => (
          <div className="space-y-6">
            {d.subscription && (
              <div className="grid gap-3 md:grid-cols-4">
                <StatCard label="Current plan" value={d.plan?.name ?? d.subscription.plan} hint={`${inr(d.subscription.monthly_price)}/month`} />
                <StatCard label="Status" value={<StatusBadge value={d.subscription.status} />}
                  hint={d.subscription.status === "trial" ? `Trial ends ${fmtDate(d.subscription.trial_ends_at, false)}` : d.subscription.current_period_end ? `Paid until ${fmtDate(d.subscription.current_period_end, false)}` : undefined} />
                <Card className="md:col-span-2 py-0"><CardContent className="space-y-3 p-4">
                  <Meter label="AI replies this month" used={d.usage.ai_replies} limit={d.subscription.monthly_ai_reply_limit} />
                  <Meter label="WhatsApp messages this month" used={d.usage.wa_messages} limit={d.subscription.monthly_wa_message_limit} />
                  {d.overage.wa_messages > 0 && <p className="text-xs text-warning">{d.overage.wa_messages} extra WhatsApp messages · {inr(d.overage.amount)} additional charge at {inr(d.subscription.extra_message_price)}/message</p>}
                </CardContent></Card>
              </div>
            )}

            <Async state={plans}>
              {(p) => (
                <div className="grid gap-4 md:grid-cols-3">
                  {Object.entries(p).map(([key, plan]) => {
                    const active = d.subscription?.plan === key;
                    return (
                      <Card key={key} className={cn(active && "ring-2 ring-primary")}>
                        <CardHeader>
                          <CardTitle className="flex items-center justify-between">{plan.name}{active && <StatusBadge value="current" tone="primary" />}</CardTitle>
                          <p className="text-2xl font-semibold">{inr(plan.monthly_price)}<span className="text-sm font-normal text-muted-foreground">/month</span></p>
                          <p className="text-xs text-muted-foreground">{inr(plan.setup_fee)} one-time setup · {plan.monthly_ai_reply_limit.toLocaleString("en-IN")} AI replies/mo</p>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <ul className="space-y-1.5 text-sm">
                            {plan.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{FEATURE_LABEL[f] ?? f}</li>)}
                          </ul>
                          {!active && <Button variant="outline" className="w-full" onClick={async () => {
                            await api(`${base}/subscription/plan`, { body: { plan: key } }); toast.success(`${plan.name} selected — submit payment to activate`);
                            void sub.reload(true); void reload();
                          }}>Choose {plan.name}</Button>}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </Async>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Submit a payment</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <div className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                    Pay by UPI or bank transfer using the details shared by the AdmitFlow team, then enter the transaction reference (UPI ref / UTR) here.
                    Your plan is activated after our team verifies the payment, usually within one business day.
                  </div>
                  <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
                    const form = e.currentTarget;
                    const v = formValues(e);
                    setBusy(true);
                    api(`${base}/payments`, { body: { amount: Number(v.amount), kind: v.kind, method: v.method, reference: v.reference, months: Number(v.months) } })
                      .then(() => { toast.success("Payment submitted for verification"); form.reset(); void sub.reload(true); })
                      .catch(() => null).finally(() => setBusy(false));
                  }}>
                    <Field id="amount" label="Amount (₹)" type="number" min={1} required defaultValue={d.subscription ? Number(d.subscription.monthly_price) : undefined} />
                    <Field id="kind" label="For">
                      <Select id="kind" name="kind" defaultValue="subscription"><option value="subscription">Subscription</option><option value="setup">Setup fee</option><option value="addon">Extra messages</option></Select>
                    </Field>
                    <Field id="method" label="Method">
                      <Select id="method" name="method" defaultValue="upi"><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="cash">Cash</option></Select>
                    </Field>
                    <Field id="months" label="Months covered" type="number" min={1} max={24} defaultValue={1} required />
                    <div className="sm:col-span-2"><Field id="reference" label="Transaction reference" required minLength={3} maxLength={120} placeholder="UPI ref / UTR number" /></div>
                    <div className="sm:col-span-2"><SubmitButton busy={busy}>Submit for verification</SubmitButton></div>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Payment history</CardTitle></CardHeader>
                <CardContent>
                  {d.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
                    <DataTable rows={d.payments} rowKey={(p) => p.id} columns={[
                      { header: "Date", cell: (p) => fmtDate(p.created_at, false) },
                      { header: "Amount", cell: (p) => inr(p.amount) },
                      { header: "For", cell: (p) => <span className="capitalize">{p.kind}</span>, className: "hidden sm:table-cell" },
                      { header: "Ref", cell: (p) => <span className="font-mono text-xs">{p.reference}</span>, className: "hidden sm:table-cell" },
                      { header: "Status", cell: (p) => <StatusBadge value={p.status} /> },
                    ]} />
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </Async>
    </>
  );
}
