import { Mail } from "lucide-react";
import { requestLocalEmailLink } from "@/lib/actions/auth";
import { privyAppId } from "@/lib/privy/config";
import { localEmailInbox, localEmailOrigin } from "@/lib/supabase/config";
import { ActionForm } from "./action-form";
import { InputField } from "./form-fields";
import { GetStartedDialog } from "./get-started";
import { PrivyGetStarted } from "./privy-login";
import { AtrialPrivyProvider } from "./privy-provider";
import type { QueryParams } from "./ui";

export function PublicAuth({ children, query, next = "/dashboard" }: { children: React.ReactNode; query: QueryParams; next?: string }) {
  const appId = privyAppId();
  const oauthReturn = [query.privy_oauth_code, query.privy_oauth_state, query.privy_oauth_provider]
    .every((value) => typeof value === "string" && value.length > 0);
  if (appId) return <AtrialPrivyProvider appId={appId}>
    <PrivyGetStarted next={next} oauthReturn={oauthReturn}>{children}</PrivyGetStarted>
  </AtrialPrivyProvider>;

  const inbox = localEmailInbox();
  return <GetStartedDialog content={localEmailOrigin() ? <>
    <ActionForm action={requestLocalEmailLink} className="stack-form" pendingLabel="Sending email…">
      <input name="next" type="hidden" value={next} />
      <InputField label="Email address" name="email" type="email" autoComplete="email" maxLength={254} required />
      <button className="button primary" type="submit"><Mail size={18} aria-hidden="true" />Continue with email</button>
    </ActionForm>
    {inbox && <p className="small muted">Check the <a className="text-link" href={inbox} target="_blank" rel="noreferrer">local inbox</a> for your sign-in link.</p>}
  </> : <p role="status" className="form-message error-message">Sign-in is temporarily unavailable. Try again shortly.</p>}>
    {children}
  </GetStartedDialog>;
}
