import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AuthScreen } from "@/components/auth-screen";
import { AtrialPrivyProvider } from "@/components/privy-provider";
import { PrivySignOut } from "@/components/privy-sign-out";
import { SignOutButton } from "@/components/sign-out-button";
import { acceptInvite } from "@/lib/actions/family";
import { isInternalAccountEmail } from "@/lib/auth-paths";
import { privyAppId } from "@/lib/privy/config";
import { requireSession } from "@/lib/session";
import { id } from "@/lib/validation";

export const metadata: Metadata = { title: "Caregiver invitation", robots: { index: false, follow: false } };

export default async function Invite({ params }: { params: Promise<{ id: string }> }) {
  const input = id.safeParse((await params).id);
  if (!input.success) notFound();
  const path = "/invite/" + input.data;
  const { supabase, user } = await requireSession(path);
  const { data: invite, error } = await supabase.from("caregiver_invites")
    .select("permission,recipient_email,accepted_at,revoked_at,expires_at,care_profiles(owner_id)")
    .eq("id", input.data).maybeSingle();
  if (error) throw new Error("Unable to load the caregiver invitation.");
  const pending = invite?.recipient_email && !invite.accepted_at && !invite.revoked_at && new Date(invite.expires_at) > new Date();
  if (invite?.care_profiles?.owner_id === user.id) {
    return <AuthScreen title={pending ? "Your caregiver invitation." : "This invitation is closed."}
      description={pending ? "The caregiver you invited can accept this link after verifying their email." : "Manage this dependant’s caregiver access in Family care."}>
      <p className="auth-switch"><Link href="/family">Go to Family care</Link></p>
    </AuthScreen>;
  }
  const verifiedEmail = user.email_confirmed_at && !isInternalAccountEmail(user.email) ? user.email : undefined;
  if (pending && invite.recipient_email === verifiedEmail?.toLowerCase()) {
    return <AuthScreen title="Accept caregiver access." description={invite.permission === "manage" ?
      "You’ve been invited to help manage this dependant’s healthcare." : "You’ve been invited to view this dependant’s healthcare."}>
      <ActionForm className="stack-form" action={acceptInvite} submit="Accept invitation">
        <input type="hidden" name="invite_id" value={input.data} />
      </ActionForm>
    </AuthScreen>;
  }
  if (verifiedEmail) {
    const { data: member, error } = await supabase.from("caregiver_access").select("care_profile_id")
      .eq("invite_id", input.data).eq("caregiver_id", user.id).eq("recipient_email", verifiedEmail.toLowerCase()).maybeSingle();
    if (error) throw new Error("Unable to load caregiver access.");
    if (member) return <AuthScreen title="Invitation already accepted." description="Open the shared profile from Family care.">
      <p className="auth-switch"><Link href="/family">Go to Family care</Link></p>
    </AuthScreen>;
  }
  const appId = privyAppId();
  return <AuthScreen title={verifiedEmail ? "Invitation unavailable." : "Verify your email to continue."}
    description={verifiedEmail ? "Sign in with the email the profile owner invited. Ask them for a new link if this one expired or was revoked." :
      "Verify the invited email in Settings, then reopen this link."}>
    <div className="invite-actions">
      {verifiedEmail ?
        <p className="small muted wrap-content">Signed in as {verifiedEmail}</p> :
        <Link className="button primary" href="/settings">Verify email in Settings</Link>}
      {appId ? <AtrialPrivyProvider appId={appId}><PrivySignOut next={path} /></AtrialPrivyProvider> : <SignOutButton next={path} />}
    </div>
  </AuthScreen>;
}
