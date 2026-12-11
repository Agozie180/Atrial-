import Link from "next/link";
import { Mail } from "lucide-react";
import { requestLocalEmailLink } from "@/lib/actions/auth";
import { privyAppId } from "@/lib/privy/config";
import { localEmailInbox, localEmailOrigin } from "@/lib/supabase/config";
import { ActionForm } from "./action-form";
import { InputField } from "./form-fields";
import { PrivyLogin } from "./privy-login";
import { ProviderSignInButtons } from "./provider-sign-in-buttons";

export function PrivyAuthOption({ next, intent }: { next: string; intent: "sign-in" | "sign-up" }) {
  const inbox = localEmailInbox();
  return <div className="auth-options">
    {privyAppId() ? <PrivyLogin intent="sign-in" next={next} /> : localEmailOrigin() ? <>
      <ActionForm action={requestLocalEmailLink} className="stack-form" pendingLabel="Sending email…">
        <input name="intent" type="hidden" value={intent} />
        <input name="next" type="hidden" value={next} />
        <InputField label="Email address" name="email" type="email" autoComplete="email" maxLength={254} required />
        <button className="button primary" type="submit"><Mail size={18} aria-hidden="true" />
          {intent === "sign-up" ? "Create account with email" : "Continue with email"}
        </button>
      </ActionForm>
      {inbox && <p className="small muted">Development emails go to the <a className="text-link" href={inbox} target="_blank" rel="noreferrer">local inbox</a>.</p>}
      <div className="sign-in-methods local-sign-in-providers">
        <ProviderSignInButtons describedBy="local-privy-status" />
        <p id="local-privy-status" className="small muted">Google, X, and Solana wallet sign-in need local Privy credentials.</p>
      </div>
    </> : <p role="status" className="form-message error-message">Sign-in is temporarily unavailable. Try again shortly.</p>}
    <div className="wallet-controls"><Link href="/demo" className="text-link small">Try the judge demo</Link>
      <Link href="/privacy" className="text-link small">Privacy</Link><Link href="/terms" className="text-link small">Terms</Link></div>
  </div>;
}
