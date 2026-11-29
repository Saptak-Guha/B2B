import { toast } from "sonner";
import { supabase } from "./supabase";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, message: string, public detail?: unknown) {
    super(message);
  }
}

function messageFrom(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    // pydantic validation errors
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc || []).slice(-1)[0] ?? "field"}: ${d.msg}`)
      .join("; ");
  }
  if (detail && typeof detail === "object" && "message" in detail) return String((detail as { message: unknown }).message);
  return status >= 500 ? "Server error — please try again" : `Request failed (${status})`;
}

async function token(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

type Opts = { method?: string; body?: unknown; form?: FormData; auth?: boolean; raw?: boolean; quiet?: boolean };

/** Single API client: attaches the Supabase access token and turns FastAPI errors into toasts. */
export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.auth !== false) {
    const t = await token();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method: opts.method || (opts.body !== undefined || opts.form ? "POST" : "GET"),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    const e = new ApiError(0, "Cannot reach the AdmitFlow API. Check your connection.");
    if (!opts.quiet) toast.error(e.message);
    throw e;
  }
  if (res.status === 401 && typeof window !== "undefined" && opts.auth !== false) {
    // full reload on expired session clears all client state
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const e = new ApiError(res.status, messageFrom(data.detail, res.status), data.detail);
    if (!opts.quiet) toast.error(e.message);
    throw e;
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Download an authenticated file (CSV/JSON export). */
export async function download(path: string, filename: string) {
  const res = await api<Response>(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
