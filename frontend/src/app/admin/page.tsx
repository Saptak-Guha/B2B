"use client";

import { Building2, IndianRupee, Inbox, LogOut, Receipt, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Logo, ThemeToggle } from "@/components/app/shell";
import { Async, DataTable, EmptyState, Field, Select, StatCard, StatusBadge, SubmitButton, Textarea, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmtDate, inr } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import type { Me, Payment } from "@/lib/types";

interface AdminOverview {
  institutes_by_status: Record<string, number>; mrr: string; paying_institutes: number;
  usage_this_month: { cost_inr: string; ai_replies: number; wa_messages: number; tokens: number };
  pending_payments: number; new_demo_requests: number; revenue_by_month: { month: string; amount: string }[]; leads_this_month: number;
}
interface AdminInstitute {
  id: string; name: string; city: string; status: string; created_at: string; plan: string | null; subscription_status: string | null;
  current_period_end: string | null; trial_ends_at: string | null; monthly_price: string | null; leads: number; ai_replies_month: number; owner_email: string | null;
}
interface UsageRow { name: string | null; institute_id: string | null; ai_replies: number; wa_messages: number; input_tokens: number; output_tokens: number; cost_inr: string | null }
interface AuditRow { id: string; action: string; entity_type: string; actor_email: string | null; institute_name: string | null; created_at: string; metadata: Record<string, unknown> }
interface DemoRequest { id: string; name: string; institute_name: string; phone: string; email: string | null; city: string | null; message: string | null; status: string; created_at: string }

export default function AdminPage() {
  const router = useRouter();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void api<Me>("/me").then((me) => {
      if (!me.is_super_admin) router.replace("/app");
      else setAllowed(true);
    }).catch(() => setAllowed(false));
  }, [router]);

  if (!allowed) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">{allowed === false ? "Access denied." : "Loading…"}</div>;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
        <Logo /><span className="rounded-full bg-brand-2/10 px-2 py-0.5 text-xs font-medium text-brand-2">Super admin</span>
        <div className="flex-1" />
        <Link href="/app" className="text-sm text-muted-foreground hover:text-foreground">Institute app</Link>
        <ThemeToggle />
        <Button variant="ghost" size="icon" aria-label="Sign out" onClick={async () => { await supabase().auth.signOut(); router.replace("/login"); }}><LogOut /></Button>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <Tabs defaultValue="overview">
          <TabsList className="flex h-auto w-full flex-wrap justify-start">
            {["overview", "institutes", "payments", "usage", "demo requests", "audit", "settings"].map((t) => (
              <TabsTrigger key={t} value={t} className="flex-none capitalize">{t}</TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="overview" className="mt-4"><OverviewTab /></TabsContent>
          <TabsContent value="institutes" className="mt-4"><InstitutesTab /></TabsContent>
          <TabsContent value="payments" className="mt-4"><PaymentsTab /></TabsContent>
          <TabsContent value="usage" className="mt-4"><UsageTab /></TabsContent>
          <TabsContent value="demo requests" className="mt-4"><DemoTab /></TabsContent>
          <TabsContent value="audit" className="mt-4"><AuditTab /></TabsContent>
          <TabsContent value="settings" className="mt-4"><SettingsTab /></TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function OverviewTab() {
  const s = useApi<AdminOverview>("/admin/overview");
  return (
    <Async state={s}>
      {(d) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="MRR (active subscriptions)" value={inr(d.mrr)} icon={IndianRupee} tone="success" />
            <StatCard label="Paying institutes" value={d.paying_institutes} icon={Building2} />
            <StatCard label="AI + infra cost this month" value={inr(Number(d.usage_this_month.cost_inr).toFixed(0))} hint={`${d.usage_this_month.ai_replies} AI replies · ${Number(d.usage_this_month.tokens).toLocaleString("en-IN")} tokens`} icon={Sparkles} tone="brand" />
            <StatCard label="Pending payments" value={d.pending_payments} icon={Receipt} tone={d.pending_payments ? "warning" : "primary"} />
            <StatCard label="New demo requests" value={d.new_demo_requests} icon={Inbox} />
            <StatCard label="Leads this month (all)" value={d.leads_this_month} icon={Users} />
            <StatCard label="WhatsApp messages this month" value={d.usage_this_month.wa_messages} />
            <StatCard label="Institutes by status" value={Object.values(d.institutes_by_status).reduce((a, b) => a + b, 0)}
              hint={Object.entries(d.institutes_by_status).map(([k, v]) => `${v} ${k}`).join(" · ")} />
          </div>
          <Card>
            <CardHeader><CardTitle className="text-sm">Verified revenue by month</CardTitle></CardHeader>
            <CardContent>
              {d.revenue_by_month.length === 0 ? <p className="text-sm text-muted-foreground">No verified payments yet.</p> : (
                <div className="h-64">
                  <ResponsiveContainer>
                    <BarChart data={d.revenue_by_month.map((r) => ({ ...r, amount: Number(r.amount) }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                      <YAxis tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                      <Tooltip formatter={(v) => inr(Number(v))} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8 }} />
                      <Bar dataKey="amount" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </Async>
  );
}

function InstitutesTab() {
  const [q, setQ] = useState("");
  const s = useApi<AdminInstitute[]>(`/admin/institutes${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
  const [editing, setEditing] = useState<AdminInstitute | null>(null);
  const [busy, setBusy] = useState(false);
  const setStatus = async (i: AdminInstitute, status: string) => {
    await api(`/admin/institutes/${i.id}/status`, { body: { status, reason: "" } });
    toast.success(`${i.name} → ${status}`);
    void s.reload(true);
  };
  return (
    <>
      <Input aria-label="Search institutes" placeholder="Search institutes" className="mb-3 max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
      <Async state={s} empty={(d) => d.length ? null : <EmptyState title="No institutes" />}>
        {(d) => (
          <DataTable rows={d} rowKey={(i) => i.id} columns={[
            { header: "Institute", cell: (i) => <div><p className="font-medium">{i.name}</p><p className="text-xs text-muted-foreground">{i.owner_email} · {i.city}</p></div> },
            { header: "Status", cell: (i) => <StatusBadge value={i.status} /> },
            { header: "Plan", cell: (i) => <span className="capitalize">{i.plan ?? "—"} <span className="text-xs text-muted-foreground">{i.subscription_status}</span></span> },
            { header: "Period end", cell: (i) => fmtDate(i.current_period_end || i.trial_ends_at, false), className: "hidden md:table-cell" },
            { header: "Leads", cell: (i) => i.leads, className: "hidden sm:table-cell tabular-nums" },
            { header: "AI/mo", cell: (i) => i.ai_replies_month, className: "hidden sm:table-cell tabular-nums" },
            { header: "", cell: (i) => (
              <div className="flex gap-1">
                {i.status !== "active" && <Button size="xs" variant="outline" onClick={() => void setStatus(i, "active")}>Activate</Button>}
                {i.status !== "suspended" && <Button size="xs" variant="ghost" className="text-destructive" onClick={() => void setStatus(i, "suspended")}>Suspend</Button>}
                <Button size="xs" variant="ghost" onClick={() => setEditing(i)}>Subscription</Button>
              </div>) },
          ]} />
        )}
      </Async>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Subscription · {editing?.name}</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            const body: Record<string, unknown> = { plan: v.plan, status: v.status, apply_plan_defaults: v.apply === "on" };
            if (v.ai) body.monthly_ai_reply_limit = Number(v.ai);
            if (v.wa) body.monthly_wa_message_limit = Number(v.wa);
            if (v.end) body.current_period_end = v.end;
            setBusy(true);
            api(`/admin/subscriptions/${editing!.id}`, { method: "PATCH", body })
              .then(() => { toast.success("Subscription updated"); setEditing(null); void s.reload(true); }).catch(() => null).finally(() => setBusy(false));
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="plan" label="Plan"><Select id="plan" name="plan" defaultValue={editing?.plan ?? "starter"}><option value="starter">Starter</option><option value="growth">Growth</option><option value="premium">Premium</option></Select></Field>
              <Field id="status" label="Status"><Select id="status" name="status" defaultValue={editing?.subscription_status ?? "active"}>
                {["trial", "pending_payment", "active", "past_due", "suspended", "cancelled"].map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}
              </Select></Field>
              <Field id="ai" label="AI reply limit / month (override)" type="number" min={0} />
              <Field id="wa" label="WhatsApp limit / month (override)" type="number" min={0} />
              <Field id="end" label="Period end" type="date" />
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="apply" className="size-4 accent-primary" /> Reset price & limits to plan defaults</label>
            <SubmitButton busy={busy} className="w-full">Save</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PaymentsTab() {
  const [status, setStatus] = useState("submitted");
  const s = useApi<Payment[]>(`/admin/payments${status ? `?status=${status}` : "?status="}`);
  const verify = async (p: Payment, approve: boolean) => {
    const note = approve ? "" : window.prompt("Reason shown to the institute (optional)") ?? "";
    await api(`/admin/payments/${p.id}/verify`, { body: { approve, note } });
    toast.success(approve ? "Payment verified — subscription activated" : "Payment rejected");
    void s.reload(true);
  };
  return (
    <>
      <Select aria-label="Payment status" className="mb-3 max-w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="submitted">Awaiting verification</option><option value="verified">Verified</option><option value="rejected">Rejected</option><option value="">All</option>
      </Select>
      <Async state={s} empty={(d) => d.length ? null : <EmptyState title="Nothing here" description="Payments submitted by institutes appear here for manual verification." />}>
        {(d) => (
          <DataTable rows={d} rowKey={(p) => p.id} columns={[
            { header: "Institute", cell: (p) => <div><p className="font-medium">{p.institute_name}</p><p className="text-xs capitalize text-muted-foreground">{p.plan} · {p.kind} · {p.months} mo</p></div> },
            { header: "Amount", cell: (p) => inr(p.amount) },
            { header: "Method / ref", cell: (p) => <span className="text-xs"><span className="uppercase">{p.method}</span> · <span className="font-mono">{p.reference}</span></span> },
            { header: "Submitted", cell: (p) => fmtDate(p.created_at), className: "hidden md:table-cell" },
            { header: "Status", cell: (p) => <StatusBadge value={p.status} /> },
            { header: "", cell: (p) => p.status === "submitted" && (
              <div className="flex gap-1"><Button size="xs" onClick={() => void verify(p, true)}>Verify</Button><Button size="xs" variant="ghost" className="text-destructive" onClick={() => void verify(p, false)}>Reject</Button></div>) },
          ]} />
        )}
      </Async>
    </>
  );
}

function UsageTab() {
  const [days, setDays] = useState("30");
  const s = useApi<UsageRow[]>(`/admin/usage?days=${days}`);
  return (
    <>
      <Select aria-label="Period" className="mb-3 max-w-40" value={days} onChange={(e) => setDays(e.target.value)}>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
      </Select>
      <Async state={s} empty={(d) => d.length ? null : <EmptyState title="No usage recorded" />}>
        {(d) => (
          <DataTable rows={d} rowKey={(r) => r.institute_id ?? "platform"} columns={[
            { header: "Institute", cell: (r) => r.name ?? "Platform" },
            { header: "AI replies", cell: (r) => r.ai_replies, className: "tabular-nums" },
            { header: "WhatsApp", cell: (r) => r.wa_messages, className: "tabular-nums" },
            { header: "Tokens in/out", cell: (r) => `${Number(r.input_tokens).toLocaleString("en-IN")} / ${Number(r.output_tokens).toLocaleString("en-IN")}`, className: "hidden md:table-cell tabular-nums" },
            { header: "Est. cost", cell: (r) => r.cost_inr ? `₹${Number(r.cost_inr).toFixed(2)}` : "—", className: "tabular-nums" },
          ]} />
        )}
      </Async>
    </>
  );
}

function DemoTab() {
  const s = useApi<DemoRequest[]>("/admin/demo-requests");
  return (
    <Async state={s} empty={(d) => d.length ? null : <EmptyState title="No demo requests yet" description="Requests from the landing page form appear here." />}>
      {(d) => (
        <DataTable rows={d} rowKey={(r) => r.id} columns={[
          { header: "Contact", cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.phone}{r.email ? ` · ${r.email}` : ""}</p></div> },
          { header: "Institute", cell: (r) => <div><p>{r.institute_name}</p><p className="text-xs text-muted-foreground">{r.city}</p></div> },
          { header: "Message", cell: (r) => <span className="line-clamp-2 text-xs text-muted-foreground">{r.message}</span>, className: "hidden md:table-cell" },
          { header: "Received", cell: (r) => fmtDate(r.created_at), className: "hidden sm:table-cell" },
          { header: "Status", cell: (r) => (
            <Select aria-label="Status" className="h-8 w-32" value={r.status} onChange={async (e) => {
              await api(`/admin/demo-requests/${r.id}`, { method: "PATCH", body: { status: e.target.value } }); void s.reload(true);
            }}><option value="new">New</option><option value="contacted">Contacted</option><option value="closed">Closed</option></Select>) },
        ]} />
      )}
    </Async>
  );
}

function AuditTab() {
  const s = useApi<AuditRow[]>("/admin/audit-logs?limit=300");
  return (
    <Async state={s} empty={(d) => d.length ? null : <EmptyState title="No audit events" />}>
      {(d) => (
        <DataTable rows={d} rowKey={(r) => r.id} columns={[
          { header: "When", cell: (r) => fmtDate(r.created_at) },
          { header: "Action", cell: (r) => <code className="text-xs">{r.action}</code> },
          { header: "Actor", cell: (r) => r.actor_email ?? "system", className: "hidden sm:table-cell" },
          { header: "Institute", cell: (r) => r.institute_name ?? "—", className: "hidden md:table-cell" },
          { header: "Details", cell: (r) => <span className="line-clamp-1 font-mono text-[11px] text-muted-foreground">{JSON.stringify(r.metadata)}</span>, className: "hidden lg:table-cell" },
        ]} />
      )}
    </Async>
  );
}

function SettingsTab() {
  const s = useApi<Record<string, unknown>>("/admin/settings");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-sm">Platform settings</CardTitle></CardHeader>
        <CardContent>
          <Async state={s} empty={(d) => Object.keys(d).length ? null : <p className="text-sm text-muted-foreground">No settings stored yet.</p>}>
            {(d) => <ul className="space-y-2 text-sm">{Object.entries(d).map(([k, v]) => <li key={k}><code className="text-xs">{k}</code><pre className="mt-1 rounded bg-muted p-2 text-xs whitespace-pre-wrap">{JSON.stringify(v, null, 2)}</pre></li>)}</ul>}
          </Async>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-sm">Set a value</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            let value: unknown;
            try { value = JSON.parse(v.value); } catch { toast.error("Value must be valid JSON (wrap text in quotes)"); return; }
            setBusy(true);
            api("/admin/settings", { method: "PUT", body: { key: v.key, value } }).then(() => { toast.success("Saved"); void s.reload(true); })
              .catch(() => null).finally(() => setBusy(false));
          }}>
            <Field id="key" label="Key" required pattern="[a-z0-9_.]{2,64}" placeholder="payment.upi_id" />
            <Field id="value" label="Value (JSON)"><Textarea id="value" name="value" required rows={4} placeholder={'"admitflow@upi"'} /></Field>
            <SubmitButton busy={busy}>Save setting</SubmitButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
