import { privyAppId } from "@/lib/privy/config";
import { PrivyLogin } from "./privy-login";

export function PrivyAuthOption({ next }: { next: string }) {
  if (!privyAppId()) return null;
  return <div className="auth-alternative">
    <p className="auth-divider">or</p>
    <PrivyLogin intent="sign-in" next={next} />
    <p className="small muted">Sign in with an email code, Google or Apple. Privy creates a Solana wallet for you.</p>
  </div>;
}
