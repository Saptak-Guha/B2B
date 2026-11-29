"use client";

import {
  Bot, CalendarCheck, Clock, GraduationCap, Hourglass, MessageSquareWarning, Percent, Sparkles, UserCheck, UserPlus, Users,
} from "lucide-react";
import Link from "next/link";
import { ChartCard, FunnelBars, HBar, TrendChart, useDateRange } from "@/components/app/charts";
import { useInstitute } from "@/components/app/institute-context";
import { Async, PageHeader, StatCard, StatusBadge } from "@/components/app/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { duration, fmtDate, relTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Overview } from "@/lib/types";

export default function OverviewPage() {
  const { base, institute, me } = useInstitute();
  const { qs, controls } = useDateRange(30);
  const state = useApi<Overview>(`${base}/analytics/overview?${qs}`);

  return (
    <>
      <PageHeader title={`Good to see you, ${(me.full_name || "there").split(" ")[0]}`}
        description={`${institute.name} · live admissions overview`} actions={controls} />
      <Async state={state} skeleton={<div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>}>
        {(d) => (
          <div className="space-y-6">
            {d.kpis.total_enquiries === 0 && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
                <p className="font-medium">No enquiries in this range yet.</p>
                <p className="mt-1 text-muted-foreground">
                  Install the website chatbot from <Link href="/app/integrations" className="text-primary underline">Integrations</Link> or
                  add a lead manually from <Link href="/app/leads" className="text-primary underline">Leads</Link>. All numbers here come from your real records.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatCard label="Total enquiries" value={d.kpis.total_enquiries} icon={Users} />
              <StatCard label="New leads" value={d.kpis.new_leads} icon={UserPlus} tone="brand" />
              <StatCard label="Qualified leads" value={d.kpis.qualified_leads} icon={UserCheck} />
              <StatCard label="Demo bookings" value={d.kpis.demo_bookings} icon={CalendarCheck} tone="warning" />
              <StatCard label="Admissions confirmed" value={d.kpis.admissions} icon={GraduationCap} tone="success" />
              <StatCard label="Conversion rate" value={`${d.kpis.conversion_rate}%`} icon={Percent} tone="success" />
              <StatCard label="Avg. first response" value={duration(d.kpis.avg_response_seconds)} icon={Clock} />
              <StatCard label="Pending follow-ups" value={d.kpis.pending_followups} icon={Hourglass} tone="warning" />
              <StatCard label="AI-handled chats" value={d.kpis.ai_handled} icon={Bot} tone="brand" />
              <StatCard label="Human-handled chats" value={d.kpis.human_handled} hint={d.kpis.awaiting_human ? `${d.kpis.awaiting_human} awaiting reply` : undefined}
                icon={MessageSquareWarning} tone={d.kpis.awaiting_human ? "destructive" : "primary"} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <ChartCard title="Daily enquiries" className="lg:col-span-2"><TrendChart data={d.daily} x="day" /></ChartCard>
              <ChartCard title="Admission funnel"><FunnelBars data={d.funnel} /></ChartCard>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Lead sources"><HBar data={d.sources} label="source" value="n" /></ChartCard>
              <ChartCard title="Course popularity"><HBar data={d.courses} label="course" value="n" /></ChartCard>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Recent conversations">
                {d.recent_conversations.length === 0 ? <p className="text-sm text-muted-foreground">No conversations yet.</p> : (
                  <ul className="divide-y">
                    {d.recent_conversations.map((c) => (
                      <li key={c.id}>
                        <Link href={`/app/conversations?id=${c.id}`} className="flex items-start gap-3 py-2.5 hover:opacity-80">
                          <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-sm font-medium">
                              {c.lead_name || "Visitor"}
                              {c.needs_human && <StatusBadge value="needs human" tone="destructive" />}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">{c.last_message}</p>
                          </div>
                          <span className="text-xs text-muted-foreground">{relTime(c.last_message_at)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </ChartCard>
              <ChartCard title="Upcoming appointments">
                {d.upcoming_appointments.length === 0 ? <p className="text-sm text-muted-foreground">No upcoming bookings.</p> : (
                  <ul className="divide-y">
                    {d.upcoming_appointments.map((a) => (
                      <li key={a.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div><p className="font-medium">{a.lead_name || "Student"}</p><p className="text-xs capitalize text-muted-foreground">{a.kind}{a.counsellor_name ? ` · ${a.counsellor_name}` : ""}</p></div>
                        <span className="text-xs text-muted-foreground">{fmtDate(a.starts_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </ChartCard>
            </div>
          </div>
        )}
      </Async>
    </>
  );
}
