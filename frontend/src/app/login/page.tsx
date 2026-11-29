"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AuthCard, routeAfterLogin } from "@/components/app/auth";
import { Field, SubmitButton, formValues } from "@/components/app/ui";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard
      title="Welcome back"
      subtitle="Sign in to your AdmitFlow workspace."
      footer={<>New institute? <Link className="font-medium text-primary hover:underline" href="/register">Create an account</Link></>}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          const v = formValues(e);
          setBusy(true);
          const { error } = await supabase().auth.signInWithPassword({ email: v.email, password: v.password });
          if (error) { toast.error(error.message); setBusy(false); return; }
          try { router.replace(await routeAfterLogin()); } catch { setBusy(false); }
        }}
      >
        <Field id="email" label="Email" type="email" autoComplete="email" required />
        <Field id="password" label="Password" type="password" autoComplete="current-password" required />
        <div className="flex justify-end text-sm"><Link className="text-primary hover:underline" href="/forgot-password">Forgot password?</Link></div>
        <SubmitButton busy={busy} className="w-full">Sign in</SubmitButton>
      </form>
    </AuthCard>
  );
}
