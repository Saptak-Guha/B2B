const TZ = "Asia/Kolkata";

export function fmtDate(v?: string | null, withTime = true) {
  if (!v) return "—";
  return new Date(v).toLocaleString("en-IN", {
    timeZone: TZ, day: "numeric", month: "short", year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

export function fmtTime(v: string) {
  return new Date(v).toLocaleTimeString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
}

export function fmtDay(v: string) {
  return new Date(v).toLocaleDateString("en-IN", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
}

export function relTime(v?: string | null) {
  if (!v) return "—";
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function inr(v?: number | string | null) {
  if (v === null || v === undefined || v === "") return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(v));
}

export function duration(seconds?: number | null) {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}

/** yyyy-mm-dd in IST, for <input type="date"> defaults */
export function isoDay(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

export const STAGES = [
  "new_enquiry", "contacted", "qualified", "counselling_scheduled",
  "demo_attended", "admission_pending", "admission_confirmed", "lost",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  new_enquiry: "New enquiry",
  contacted: "Contacted",
  qualified: "Qualified",
  counselling_scheduled: "Counselling scheduled",
  demo_attended: "Demo attended",
  admission_pending: "Admission pending",
  admission_confirmed: "Admission confirmed",
  lost: "Lost",
};

export const LANGUAGES: Record<string, string> = {
  en: "English", bn: "Bengali", hi: "Hindi", hinglish: "Hinglish", banglish: "Banglish",
};

export const SOURCES = ["website", "whatsapp", "manual", "csv", "other"] as const;
