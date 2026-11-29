"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AuthCard, routeAfterLogin } from "@/components/app/auth";
import { Field, SubmitButton, formValues } from "@/components/app/ui";
import { supabase } from "@/lib/supabase";

/** Landing page for Supabase recovery and invite links: the client exchanges the link for a session. */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sb = supabase();
    const code = new URLSearchParams(window.location.search).get("code");
    if (code) void sb.auth.exchangeCodeForSession(code).then(({ error }) => { if (!error) setReady(true); });
    void sb.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN")) setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <AuthCard title="Choose a new password" subtitle={ready ? "Set a password for your account." : "Validating your link…"}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          const v = formValues(e);
          if (v.password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
          if (v.password !== v.confirm) { toast.error("Passwords don't match"); return; }
          setBusy(true);
          const { error } = await supabase().auth.updateUser({ password: v.password });
          if (error) { toast.error(error.message); setBusy(false); return; }
          toast.success("Password updated");
          router.replace(await routeAfterLogin().catch(() => "/login"));
        }}
      >
        <Field id="password" label="New password" type="password" autoComplete="new-password" required minLength={8} disabled={!ready} />
        <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password" required disabled={!ready} />
        <SubmitButton busy={busy} disabled={!ready} className="w-full">Update password</SubmitButton>
      </form>
    </AuthCard>
  );
}
