import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, LockKeyhole, Wallet } from "lucide-react";
import { ProfileForm } from "@/components/profile-form";
import { PrivySignInMethods } from "@/components/privy-sign-in-methods";
import { PrivyWalletSettings } from "@/components/privy-wallet";
import { IconTile, PageHeading, Success, type QueryPage } from "@/components/ui";
import { isInternalAccountEmail } from "@/lib/auth-paths";
import { privyAppId } from "@/lib/privy/config";
import { workspace } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function Settings({ searchParams }: QueryPage) {
  const { supabase, user, personal } = await workspace();
  const appId = privyAppId();
  const account = appId ? await supabase.from("privy_accounts").select("privy_user_id").eq("user_id", user.id).maybeSingle() : null;
  const verifiedEmail = user.email_confirmed_at && !isInternalAccountEmail(user.email) ? user.email : undefined;
  const query = await searchParams;
  return <>
    <PageHeading title="Settings" description="Manage your personal profile and account." />
    <Success>{query.notice === "saved" ? "Profile updated." : null}</Success>
    <div className="settings-grid">
      <section className="panel section-stack"><h2 className="subheading">Personal profile</h2>
        <ProfileForm profile={personal} zone={personal.time_zone} />
      </section>
      <div className="section-stack">
        <section className="panel section-stack"><div className="card-top"><IconTile icon={LockKeyhole} /><div>
          <h2 className="subheading">Account</h2><p className="muted wrap-content">{verifiedEmail ?? "Privy account"}</p></div></div>
          {account?.data && <PrivySignInMethods linkedId={account.data.privy_user_id} needsEmail={!verifiedEmail} />}
          <Link className="text-link" href="/notifications">Device reminders <ArrowRight size={15} /></Link>
        </section>
        {account && <section className="panel section-stack">
          <div className="card-top"><IconTile icon={Wallet} /><h2 className="subheading">Atrial wallet</h2></div>
          {account.error ? <p className="form-message error-message" role="alert">Wallet settings are temporarily unavailable.</p> :
            <PrivyWalletSettings linkedId={account.data?.privy_user_id ?? null} />}
        </section>}
      </div>
    </div>
  </>;
}
