"use client";

import { useRef, useState } from "react";
import { useLogin, usePrivy } from "@privy-io/react-auth";
import { ArrowRight, LoaderCircle, Wallet } from "lucide-react";
import { exchangePrivyAccount } from "@/lib/privy/client";

type Props = { intent: "sign-in"; next: string; linkedId?: string } | { intent: "link" };

export function PrivyLogin(props: Props) {
  const { ready, authenticated, user, logout } = usePrivy();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const expectedId = props.intent === "sign-in" ? props.linkedId : undefined;
  const wrongAccount = !!(expectedId && authenticated && user?.id !== expectedId);

  async function exchange(id: string) {
    if (busy.current) return;
    if (expectedId && id !== expectedId) {
      setError("Choose the Privy account you linked to Atrial.");
      return;
    }
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await exchangePrivyAccount(props.intent);
      if (props.intent === "link") window.location.reload();
      else window.location.assign(props.next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t finish signing in. Try again.");
      busy.current = false;
      setPending(false);
    }
  }

  const { login } = useLogin({
    onComplete: ({ user }) => void exchange(user.id),
    onError: (code) => {
      if (code === "disallowed_login_method") setError("This sign-in method is unavailable. Choose another method.");
      else if (code !== "exited_auth_flow") setError("Couldn’t complete sign-in. Try again.");
    },
  });

  async function endPrivySession() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await logout();
    } catch {
      setError("Couldn’t close the Privy session. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function begin(wallet = false) {
    setError("");
    if (wrongAccount) {
      await endPrivySession();
      return;
    }
    if (authenticated && user) await exchange(user.id);
    else if (props.intent === "link") login({ loginMethods: ["email"] });
    else if (wallet) login({ loginMethods: ["wallet"] });
    else login();
  }

  const label = wrongAccount ? "Sign out of this Privy account" : props.intent === "link" ? "Link Privy sign-in" :
    expectedId ? "Sign in to your Privy wallet" : "Continue with Privy";
  const contact = user?.email?.address ?? user?.google?.email ?? user?.apple?.email;

  return <div className="privy-login">
    <button type="button" className="button primary" disabled={!ready || pending} onClick={() => begin()}>
      {pending ? <><LoaderCircle className="spin" size={16} /> Connecting…</> : <>{label}<ArrowRight size={15} /></>}
    </button>
    {props.intent === "sign-in" && !authenticated && <button type="button" className="button secondary"
      disabled={!ready || pending} onClick={() => begin(true)}>
      <Wallet size={16} /> Sign in with a Solana wallet
    </button>}
    {authenticated && !wrongAccount && <div className="privy-session">
      {contact && <span className="small muted wrap-content">{contact}</span>}
      <button type="button" className="text-button" onClick={endPrivySession} disabled={pending}>Use a different Privy account</button>
    </div>}
    {error && <p role="alert" className="form-message error-message">{error}</p>}
  </div>;
}
