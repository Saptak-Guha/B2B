"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AuthCard } from "@/components/app/auth";
import { Field, SubmitButton, formValues } from "@/components/app/ui";
import { supabase } from "@/lib/supabase";

export default function RegisterPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  if (sent) {
    return (
      <AuthCard title="Check your inbox" subtitle={`We sent a confirmation link to ${sent}. Open it to activate your account, then sign in.`}>
        <Link href="/login" className="text-sm font-medium text-primary hover:underline">Go to sign in →</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="Create your institute account"
      subtitle="14-day trial. No card required."
      footer={<>Already have an account? <Link className="font-medium text-primary hover:underline" href="/login">Sign in</Link></>}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          const v = formValues(e);
          if (v.password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
          if (v.password !== v.confirm) { toast.error("Passwords don't match"); return; }
          setBusy(true);
          const { data, error } = await supabase().auth.signUp({
            email: v.email, password: v.password,
            options: { data: { full_name: v.full_name }, emailRedirectTo: `${window.location.origin}/login` },
          });
          setBusy(false);
          if (error) { toast.error(error.message); return; }
          if (data.session) router.replace("/onboarding");
          else setSent(v.email);
        }}
      >
        <Field id="full_name" label="Your full name" autoComplete="name" required maxLength={120} />
        <Field id="email" label="Work email" type="email" autoComplete="email" required />
        <Field id="password" label="Password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
        <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password" required />
        <p className="text-xs text-muted-foreground">
          By creating an account you agree to our <Link href="/terms" className="underline">Terms</Link> and{" "}
          <Link href="/privacy" className="underline">Privacy Policy</Link>.
        </p>
        <SubmitButton busy={busy} className="w-full">Create account</SubmitButton>
      </form>
    </AuthCard>
  );
}
