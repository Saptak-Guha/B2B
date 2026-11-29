"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

/** Fetch `path` (null = skip). Returns data/error/loading and a reload function. */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const [state, setState] = useState<{ key: string | null; data?: T; error: Error | null; loading: boolean }>({
    key: null, error: null, loading: !!path,
  });

  const load = useCallback(async (silent = false) => {
    if (!path) return;
    if (!silent) setState((s) => ({ ...s, loading: true }));
    try {
      const d = await api<T>(path, { quiet: silent });
      setState({ key: path, data: d, error: null, loading: false });
    } catch (e) {
      setState((s) => (silent ? s : { ...s, key: path, error: e as Error, loading: false }));
    }
  }, [path]);

  useEffect(() => {
    void load();
    if (!opts.pollMs) return;
    const t = setInterval(() => void load(true), opts.pollMs);
    return () => clearInterval(t);
  }, [load, opts.pollMs]);

  const stale = state.key !== path;
  return {
    data: stale ? undefined : state.data,
    error: stale ? null : state.error,
    loading: stale ? !!path : state.loading,
    reload: load,
  };
}
