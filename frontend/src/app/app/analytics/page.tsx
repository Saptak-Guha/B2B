"use client";

import { ChartCard, FunnelBars, HBar, TrendChart, useDateRange } from "@/components/app/charts";
import { useInstitute } from "@/components/app/institute-context";
import { Async, PageHeader, StatCard } from "@/components/app/ui";
import { duration } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Overview } from "@/lib/types";

export default function AnalyticsPage() {
  const { base } = useInstitute();
  const { qs, controls } = useDateRange(90);
  const state = useApi<Overview>(`${base}/analytics/overview?${qs}`);
  return (
    <>
      <PageHeader title="Analytics" description="Enquiry-to-admission performance from your real records." actions={controls} />
      <Async state={state}>
        {(d) => {
          const stageCount = (s: string) => d.funnel.find((f) => f.stage === s)?.count ?? 0;
          const progressed = d.kpis.total_enquiries - stageCount("new_enquiry") - stageCount("lost");
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard label="Enquiries" value={d.kpis.total_enquiries} />
                <StatCard label="Progressed beyond new" value={progressed} />
                <StatCard label="Conversion rate" value={`${d.kpis.conversion_rate}%`} tone="success" />
                <StatCard label="Avg. first response" value={duration(d.kpis.avg_response_seconds)} />
              </div>
              <ChartCard title="Monthly enquiries vs admissions (last 12 months)"><TrendChart data={d.monthly} x="month" height={280} /></ChartCard>
              <div className="grid gap-4 lg:grid-cols-3">
                <ChartCard title="Daily trend in range" className="lg:col-span-2"><TrendChart data={d.daily} x="day" /></ChartCard>
                <ChartCard title="Funnel"><FunnelBars data={d.funnel} /></ChartCard>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Sources"><HBar data={d.sources} label="source" value="n" /></ChartCard>
                <ChartCard title="Top courses"><HBar data={d.courses} label="course" value="n" /></ChartCard>
              </div>
            </div>
          );
        }}
      </Async>
    </>
  );
}
