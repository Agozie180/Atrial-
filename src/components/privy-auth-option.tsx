import { privyAppId } from "@/lib/privy/config";
import { PrivyLogin } from "./privy-login";

export function PrivyAuthOption({ next }: { next: string }) {
  if (!privyAppId()) return <p role="status" className="form-message error-message">Sign-in is temporarily unavailable. Try again shortly.</p>;
  return <div className="auth-options">
    <PrivyLogin intent="sign-in" next={next} />
    <p className="small muted">Use an email code, a social account, or a compatible Solana wallet.</p>
  </div>;
}
