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
  const { data: permission, error } = await supabase.rpc("caregiver_invite_permission", { invite_id: input.data });
  if (error) throw new Error("Unable to load the caregiver invitation.");
  const needsEmail = !user.email_confirmed_at || !user.email || isInternalAccountEmail(user.email);
  return <AuthScreen title={permission ? "Accept caregiver access." : "Invitation unavailable."}
    description={permission ?
      (permission === "manage" ? "You’ve been invited to help manage this dependant’s healthcare." : "You’ve been invited to view this dependant’s healthcare.") :
      needsEmail ? "Verify your email in Settings, then reopen the invitation link." :
        "This link may have expired, been used or been revoked. If it was addressed to an email, sign in with that address."}>
    {permission && <ActionForm className="stack-form" action={acceptInvite} submit="Accept invitation">
      <input type="hidden" name="invite_id" value={input.data} />
    </ActionForm>}
    <p className="auth-switch"><Link href={needsEmail ? "/settings" : "/family"}>{needsEmail ? "Verify email in Settings" : "Go to Family care"}</Link></p>
  </AuthScreen>;
}
