import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AuthScreen } from "@/components/auth-screen";
import { acceptInvite } from "@/lib/actions/family";
import { isInternalAccountEmail } from "@/lib/auth-paths";
import { requireSession } from "@/lib/session";
import { id } from "@/lib/validation";

export const metadata: Metadata = { title: "Caregiver invitation", robots: { index: false, follow: false } };

export default async function Invite({ params }: { params: Promise<{ id: string }> }) {
  const input = id.safeParse((await params).id);
  if (!input.success) notFound();
  const { supabase, user } = await requireSession("/invite/" + input.data);
  const { data, error } = await supabase.from("caregiver_invites").select("id, recipient_email, permission").eq("id", input.data)
    .is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw new Error("Unable to load the caregiver invitation.");
  const needsEmail = !user.email_confirmed_at || !user.email || isInternalAccountEmail(user.email);
  const available = data && !needsEmail && data.recipient_email === user.email?.toLowerCase();
  return <AuthScreen title={available ? "Accept caregiver access." : "Invitation unavailable."}
    description={available ?
      (data.permission === "manage" ? "You’ve been invited to help manage this dependant’s healthcare." : "You’ve been invited to view this dependant’s healthcare.") :
      needsEmail ? "Verify the invited email in Settings to accept caregiver access." :
        "Sign in with the invited email and make sure your invitation is still valid."}>
    {available && <ActionForm className="stack-form" action={acceptInvite} submit="Accept invitation">
      <input type="hidden" name="invite_id" value={data.id} />
    </ActionForm>}
    <p className="auth-switch"><Link href={needsEmail ? "/settings" : "/family"}>{needsEmail ? "Verify email in Settings" : "Go to Family care"}</Link></p>
  </AuthScreen>;
}
