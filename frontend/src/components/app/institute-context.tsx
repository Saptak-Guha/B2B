"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Institute, Me, Membership } from "@/lib/types";

const KEY = "admitflow:institute";

interface Ctx {
  me: Me;
  membership: Membership;
  institute: Institute;
  isOwner: boolean;
  /** API path prefix for the selected institute, e.g. /institutes/<id> */
  base: string;
  reload: () => Promise<void>;
  switchTo: (id: string) => void;
}

const InstituteContext = createContext<Ctx | null>(null);

export function useInstitute() {
  const c = useContext(InstituteContext);
  if (!c) throw new Error("useInstitute must be used inside <InstituteProvider>");
  return c;
}

function storedId() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function InstituteProvider({ children, fallback }: { children: React.ReactNode; fallback: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<{ me: Me; membership: Membership; institute: Institute } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (preferId?: string) => {
    try {
      const me = await api<Me>("/me");
      if (!me.memberships.length) {
        router.replace(me.is_super_admin ? "/admin" : "/onboarding");
        return;
      }
      const want = preferId ?? storedId();
      // the stored id is only a preference: it must match a membership the API returned
      const membership = me.memberships.find((m) => m.institute_id === want) ?? me.memberships[0];
      try { localStorage.setItem(KEY, membership.institute_id); } catch { /* private mode */ }
      const institute = await api<Institute>(`/institutes/${membership.institute_id}`);
      setState({ me, membership, institute });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session load
  useEffect(() => { void load(); }, [load]);

  const value = useMemo<Ctx | null>(() => state && {
    ...state,
    isOwner: state.membership.role === "owner",
    base: `/institutes/${state.membership.institute_id}`,
    reload: () => load(state.membership.institute_id),
    switchTo: (id: string) => { void load(id); router.push("/app"); },
  }, [state, load, router]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div>
          <p className="font-medium">We couldn&apos;t load your workspace</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          <button className="mt-4 text-sm text-primary underline" onClick={() => { setError(null); void load(); }}>Retry</button>
        </div>
      </div>
    );
  }
  if (!value) return <>{fallback}</>;
  return <InstituteContext.Provider value={value}>{children}</InstituteContext.Provider>;
}
