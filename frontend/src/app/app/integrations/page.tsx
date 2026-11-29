"use client";

import { CalendarDays, Copy, ExternalLink, Globe, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, ConfirmDialog, Field, PageHeader, StatusBadge, SubmitButton, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { API_URL, api } from "@/lib/api";
import { useApi } from "@/lib/hooks";

interface Integrations {
  widget: { key: string; snippet: string; allowed_domains: string[] };
  whatsapp: { connected: boolean; config: { phone_number_id: string; waba_id: string | null; display_phone: string | null } | null;
    status: string | null; webhook_url: string; verify_token_configured: boolean };
  google_calendar: { mode: string };
}

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(() => toast.success("Copied"));
}

function WidgetPreview({ widgetKey }: { widgetKey: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const s = document.createElement("script");
    s.src = `${API_URL}/widget.js`;
    s.dataset.key = widgetKey;
    s.async = true;
    document.body.appendChild(s);
    return () => {
      s.remove();
      document.getElementById("admitflow-widget")?.remove();
      (window as unknown as { __admitflowLoaded?: boolean }).__admitflowLoaded = false;
    };
  }, [on, widgetKey]);
  return (
    <Button variant="outline" onClick={() => setOn((v) => !v)} aria-pressed={on}>
      {on ? "Hide live preview" : "Open live preview"}
    </Button>
  );
}

export default function IntegrationsPage() {
  const { base, institute, reload } = useInstitute();
  const state = useApi<Integrations>(`${base}/integrations`);
  const [busy, setBusy] = useState(false);
  const [disconnect, setDisconnect] = useState(false);

  return (
    <>
      <PageHeader title="Integrations" description="Connect the channels students use to reach you." />
      <Async state={state}>
        {(d) => (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><Globe className="size-4 text-primary" /> Website chatbot</CardTitle>
                <CardDescription>Paste this before the closing &lt;/body&gt; tag of your website.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="relative">
                  <pre className="overflow-x-auto rounded-lg bg-muted p-3 pr-12 text-xs"><code>{d.widget.snippet}</code></pre>
                  <Button size="icon-sm" variant="ghost" className="absolute top-2 right-2" aria-label="Copy snippet" onClick={() => copy(d.widget.snippet)}><Copy /></Button>
                </div>
                <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => {
                  const v = formValues(e);
                  setBusy(true);
                  api(base, { method: "PATCH", body: { allowed_domains: v.domains.split(",").map((x) => x.trim()).filter(Boolean) } })
                    .then(() => { toast.success("Allowed domains updated"); void state.reload(true); void reload(); })
                    .catch(() => null).finally(() => setBusy(false));
                }}>
                  <div className="flex-1">
                    <Field id="domains" label="Allowed domains" defaultValue={d.widget.allowed_domains.join(", ")} placeholder="myinstitute.in"
                      hint="The widget refuses to load on any other site. Subdomains are included automatically." />
                  </div>
                  <SubmitButton busy={busy} variant="outline" className="sm:mb-5">Save domains</SubmitButton>
                </form>
                <div className="flex flex-wrap items-center gap-2">
                  <WidgetPreview widgetKey={d.widget.key} />
                  <p className="text-xs text-muted-foreground">The preview runs on this dashboard&apos;s domain and creates real test leads you can delete.</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><MessageCircle className="size-4 text-success" /> WhatsApp (official Cloud API)
                  {d.whatsapp.connected ? <StatusBadge value="connected" /> : <StatusBadge value="not connected" tone="muted" />}
                </CardTitle>
                <CardDescription>Uses Meta&apos;s official WhatsApp Business Cloud API only. Requires the Growth or Premium plan.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>In <a className="text-primary underline" href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer">Meta for Developers <ExternalLink className="inline size-3" /></a>, create a Business app and add the WhatsApp product.</li>
                  <li><b className="text-foreground">Sandbox:</b> Meta gives you a free test number. Add your own phone as a recipient, then copy the test <i>Phone number ID</i> and a temporary access token below.</li>
                  <li>Under WhatsApp → Configuration, set the webhook URL below and the verify token your AdmitFlow admin configured, then subscribe to <code>messages</code>.</li>
                  <li><b className="text-foreground">Production:</b> verify your business, add your real number, and use a permanent System User token. Message templates need Meta approval.</li>
                </ol>
                <div className="flex items-center gap-2 rounded-lg bg-muted p-2">
                  <code className="flex-1 truncate text-xs">{d.whatsapp.webhook_url}</code>
                  <Button size="icon-xs" variant="ghost" aria-label="Copy webhook URL" onClick={() => copy(d.whatsapp.webhook_url)}><Copy /></Button>
                </div>
                {!d.whatsapp.verify_token_configured && <p className="text-xs text-warning">The platform webhook verify token is not configured on the server yet — contact your AdmitFlow administrator.</p>}

                {d.whatsapp.connected && d.whatsapp.config ? (
                  <div className="space-y-3">
                    <p>Connected number: <b>{d.whatsapp.config.display_phone || "—"}</b> · Phone number ID <code>{d.whatsapp.config.phone_number_id}</code></p>
                    <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => {
                      const v = formValues(e);
                      setBusy(true);
                      api<{ message_id: string }>(`${base}/integrations/whatsapp/test`, { body: { to: v.to } })
                        .then(() => toast.success("Test template 'hello_world' sent")).catch(() => null).finally(() => setBusy(false));
                    }}>
                      <div className="flex-1"><Field id="to" label="Send test message to" type="tel" required placeholder="+91 98xxxxxxxx" hint="Sends Meta's pre-approved hello_world template (works in sandbox)." /></div>
                      <SubmitButton busy={busy} variant="outline" className="sm:mb-5">Send test</SubmitButton>
                    </form>
                    <Button variant="destructive" onClick={() => setDisconnect(true)}>Disconnect WhatsApp</Button>
                  </div>
                ) : (
                  <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
                    const v = formValues(e);
                    setBusy(true);
                    api(`${base}/integrations/whatsapp`, { method: "PUT", body: {
                      phone_number_id: v.phone_number_id.trim(), waba_id: v.waba_id.trim() || null, access_token: v.access_token.trim(), verify: true,
                    } }).then(() => { toast.success("WhatsApp connected"); void state.reload(true); }).catch(() => null).finally(() => setBusy(false));
                  }}>
                    <Field id="phone_number_id" label="Phone number ID" required pattern="\d{5,30}" inputMode="numeric" />
                    <Field id="waba_id" label="WhatsApp Business Account ID (optional)" pattern="\d{5,30}" inputMode="numeric" />
                    <div className="sm:col-span-2">
                      <Field id="access_token" label="Access token" type="password" required minLength={20} autoComplete="off"
                        hint="Encrypted at rest on the server and never shown again." />
                    </div>
                    <div className="sm:col-span-2"><SubmitButton busy={busy}>Verify & connect</SubmitButton></div>
                  </form>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="size-4 text-brand-2" /> Google Calendar</CardTitle>
                <CardDescription>Students get an “Add to Google Calendar” link when they book. Two-way calendar sync is not available yet.</CardDescription>
              </CardHeader>
            </Card>
          </div>
        )}
      </Async>
      <ConfirmDialog open={disconnect} onOpenChange={setDisconnect} destructive confirmLabel="Disconnect" title="Disconnect WhatsApp?"
        description={`${institute.name} will stop receiving and sending WhatsApp messages. The stored token is deleted.`}
        onConfirm={async () => { await api(`${base}/integrations/whatsapp`, { method: "DELETE" }); toast.success("Disconnected"); void state.reload(true); }} />
    </>
  );
}
