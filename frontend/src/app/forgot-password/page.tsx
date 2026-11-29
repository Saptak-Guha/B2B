"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { AuthCard } from "@/components/app/auth";
import { Field, SubmitButton, formValues } from "@/components/app/ui";
import { supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <AuthCard
      title="Reset your password"
      subtitle={done ? "If an account exists for that email, a reset link is on its way." : "We'll email you a secure reset link."}
      footer={<Link className="text-primary hover:underline" href="/login">Back to sign in</Link>}
    >
      {!done && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            const v = formValues(e);
            setBusy(true);
            const { error } = await supabase().auth.resetPasswordForEmail(v.email, {
              redirectTo: `${window.location.origin}/reset-password`,
            });
            setBusy(false);
            if (error) toast.error(error.message);
            else setDone(true); // same message either way: don't reveal which emails exist
          }}
        >
          <Field id="email" label="Email" type="email" autoComplete="email" required />
          <SubmitButton busy={busy} className="w-full">Send reset link</SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
