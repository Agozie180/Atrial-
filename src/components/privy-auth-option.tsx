import { privyAppId } from "@/lib/privy/config";
import Link from "next/link";
import { PrivyLogin } from "./privy-login";

export function PrivyAuthOption({ next }: { next: string }) {
  return <div className="auth-options">
    {privyAppId() ? <PrivyLogin intent="sign-in" next={next} /> : <p role="status" className="form-message error-message">Sign-in is temporarily unavailable. Try again shortly.</p>}
    <div className="wallet-controls"><Link href="/demo" className="text-link small">Try the judge demo</Link>
      <Link href="/privacy" className="text-link small">Privacy</Link><Link href="/terms" className="text-link small">Terms</Link></div>
  </div>;
}
