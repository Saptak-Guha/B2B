"use client";

import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, DataTable, Field, PageHeader, Select, StatusBadge, SubmitButton, formValues } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { TeamMember } from "@/lib/types";

export default function TeamPage() {
  const { base, isOwner, me } = useInstitute();
  const team = useApi<TeamMember[]>(`${base}/team`);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const update = async (m: TeamMember, body: Partial<Pick<TeamMember, "role" | "is_active">>) => {
    await api(`${base}/team/${m.id}`, { method: "PATCH", body });
    toast.success("Member updated");
    void team.reload(true);
  };

  return (
    <>
      <PageHeader title="Team" description="Owners manage everything; counsellors see their assigned and unassigned leads."
        actions={isOwner && <Button onClick={() => setOpen(true)}><UserPlus /> Invite member</Button>} />
      <Async state={team}>
        {(d) => (
          <DataTable rows={d} rowKey={(m) => m.id} columns={[
            { header: "Member", cell: (m) => <div><p className="font-medium">{m.full_name || m.email}{m.user_id === me.id && <span className="text-xs text-muted-foreground"> (you)</span>}</p><p className="text-xs text-muted-foreground">{m.email}</p></div> },
            { header: "Role", cell: (m) => isOwner && m.user_id !== me.id ? (
              <Select aria-label={`Role for ${m.email}`} value={m.role} className="h-8 w-32" onChange={(e) => void update(m, { role: e.target.value as TeamMember["role"] })}>
                <option value="owner">Owner</option><option value="counsellor">Counsellor</option>
              </Select>) : <span className="capitalize">{m.role}</span> },
            { header: "Open leads", cell: (m) => m.open_leads, className: "hidden sm:table-cell tabular-nums" },
            { header: "Status", cell: (m) => <StatusBadge value={m.is_active ? "active" : "deactivated"} tone={m.is_active ? "success" : "muted"} /> },
            { header: "Joined", cell: (m) => fmtDate(m.created_at, false), className: "hidden md:table-cell text-muted-foreground" },
            { header: "", cell: (m) => isOwner && m.user_id !== me.id && (
              <Button size="sm" variant="ghost" onClick={() => void update(m, { is_active: !m.is_active })}>{m.is_active ? "Deactivate" : "Reactivate"}</Button>) },
          ]} />
        )}
      </Async>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a team member</DialogTitle>
            <DialogDescription>They&apos;ll receive an email to set their password. Deactivating a member returns their leads to the unassigned pool.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => {
            const v = formValues(e);
            setBusy(true);
            api(`${base}/team`, { body: { email: v.email, full_name: v.full_name, role: v.role }, quiet: true })
              .then(() => { toast.success(`Invited ${v.email}`); setOpen(false); void team.reload(true); })
              .catch((err: ApiError) => toast.error(err.status === 503 ? "Email invites are not configured on the server (SUPABASE_SERVICE_ROLE_KEY)." : err.message))
              .finally(() => setBusy(false));
          }}>
            <Field id="full_name" label="Full name" required />
            <Field id="email" label="Email" type="email" required />
            <Field id="role" label="Role">
              <Select id="role" name="role" defaultValue="counsellor"><option value="counsellor">Counsellor</option><option value="owner">Owner</option></Select>
            </Field>
            <SubmitButton busy={busy} className="w-full">Send invite</SubmitButton>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
