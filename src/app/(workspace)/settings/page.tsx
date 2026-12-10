import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, LockKeyhole, Wallet } from "lucide-react";
import { ProfileForm } from "@/components/profile-form";
import { ActionForm } from "@/components/action-form";
import { InputField } from "@/components/form-fields";
import { PrivySignInMethods } from "@/components/privy-sign-in-methods";
import { PrivyWalletSettings } from "@/components/privy-wallet";
import { IconTile, PageHeading, Success, type QueryPage } from "@/components/ui";
import { isInternalAccountEmail } from "@/lib/auth-paths";
import { privyAppId } from "@/lib/privy/config";
import { workspace } from "@/lib/session";
import { timeZoneChoices } from "@/lib/time-zones";
import { deleteAccount } from "@/lib/actions/account";

export const metadata: Metadata = { title: "Settings" };

export default async function Settings({ searchParams }: QueryPage) {
  const { supabase, user, personal, active } = await workspace();
  const appId = privyAppId();
  const account = appId ? await supabase.from("privy_accounts").select("privy_user_id").eq("user_id", user.id).maybeSingle() : null;
  const verifiedEmail = user.email_confirmed_at && !isInternalAccountEmail(user.email) ? user.email : undefined;
  const query = await searchParams;
  return <>
    <PageHeading title="Settings" description="Manage your personal profile and account." />
    <Success>{query.notice === "saved" ? `Profile updated. Default time zone is ${timeZoneChoices(personal.time_zone).current.label}.` : null}</Success>
    <div className="settings-grid">
      <section className="panel section-stack"><h2 className="subheading">Personal profile</h2>
        <ProfileForm profile={personal} zone={personal.time_zone} />
        {active.id !== personal.id && <p className="small muted">Change a dependant’s time zone in <Link className="text-link" href="/family">Family care</Link>.</p>}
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
        <section className="panel section-stack" aria-label="Privacy and data">
          <h2 className="subheading">Privacy and data</h2>
          <p className="small muted">Your export contains health records and wallet activity. Keep the downloaded file private.</p>
          <div className="wallet-controls"><a className="button secondary small-button" href="/api/account/export" download>Export my data</a>
            <Link className="text-link" href="/privacy">Privacy</Link><Link className="text-link" href="/terms">Terms</Link><Link className="text-link" href="/contact">Contact</Link></div>
          <details className="card-notes">
            <summary>Delete my account</summary>
            <p className="small muted">This permanently removes your active Atrial records. Privy and any Solana funds remain. Make sure you can still access any funded wallet or earning position.</p>
            <ActionForm action={deleteAccount} className="stack-form section-gap" pendingLabel="Deleting account…">
              <label className="small"><input type="checkbox" name="wallet_acknowledgement" required /> I have checked access to any wallet funds.</label>
              <InputField name="confirmation" label="Type DELETE to confirm" required maxLength={6} autoComplete="off" />
              <button type="submit" className="button danger small-button">Permanently delete account</button>
            </ActionForm>
          </details>
        </section>
      </div>
    </div>
  </>;
}
