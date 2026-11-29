"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useState } from "react";
import { STAGE_LABEL, isoDay, type Stage } from "@/lib/format";

const tooltipStyle = {
  background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)", fontSize: 12,
};

export function ChartCard({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle className="text-sm font-medium">{title}</CardTitle></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function NoData() {
  return <div className="grid h-full min-h-40 place-items-center text-sm text-muted-foreground">No data in this range yet.</div>;
}

export function TrendChart({ data, x, height = 240 }: {
  data: { enquiries: number; admissions: number; [k: string]: unknown }[]; x: string; height?: number;
}) {
  if (!data.some((d) => d.enquiries || d.admissions)) return <NoData />;
  return (
    <div style={{ height }} role="img" aria-label="Enquiries and admissions over time">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <defs>
            <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.3} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false}
            tickFormatter={(v: string) => (v.length === 10 ? v.slice(5) : v)} minTickGap={16} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={tooltipStyle} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area type="monotone" dataKey="enquiries" name="Enquiries" stroke="var(--chart-1)" fill="url(#g1)" strokeWidth={2} />
          <Area type="monotone" dataKey="admissions" name="Admissions" stroke="var(--chart-3)" fill="transparent" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FunnelBars({ data }: { data: { stage: Stage; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  if (!data.some((d) => d.count)) return <NoData />;
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.stage} className="text-sm">
          <div className="mb-1 flex justify-between"><span>{STAGE_LABEL[d.stage]}</span><span className="tabular-nums text-muted-foreground">{d.count}</span></div>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-gradient-to-r from-primary to-brand-2" style={{ width: `${(d.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function HBar({ data, label, value }: { data: Record<string, unknown>[]; label: string; value: string }) {
  if (!data.length) return <NoData />;
  return (
    <div style={{ height: Math.max(160, data.length * 34) }} role="img" aria-label="Breakdown chart">
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
          <XAxis type="number" allowDecimals={false} hide />
          <YAxis type="category" dataKey={label} width={120} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
          <Bar dataKey={value} name="Leads" fill="var(--chart-2)" radius={[0, 4, 4, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Date range picker (IST calendar days) producing API query params. */
export function useDateRange(days = 30) {
  const today = new Date();
  const [range, setRange] = useState({ from: isoDay(new Date(today.getTime() - days * 86400000)), to: isoDay(today) });
  // inclusive end date: send the following midnight IST
  const qs = `date_from=${encodeURIComponent(`${range.from}T00:00:00+05:30`)}&date_to=${encodeURIComponent(
    new Date(new Date(`${range.to}T00:00:00+05:30`).getTime() + 86400000).toISOString())}`;
  const controls = (
    <div className="flex items-end gap-2">
      <label className="text-xs text-muted-foreground">From
        <input type="date" className="field mt-1 h-8" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
      </label>
      <label className="text-xs text-muted-foreground">To
        <input type="date" className="field mt-1 h-8" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
      </label>
    </div>
  );
  return { qs, controls };
}
