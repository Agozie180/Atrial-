"use client";

import { useRef, useState } from "react";
import { getAccessToken, useLogin, usePrivy } from "@privy-io/react-auth";
import { ArrowRight, LoaderCircle } from "lucide-react";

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
      const token = await getAccessToken();
      if (!token) throw new Error("Your Privy session expired. Sign in again.");
      const response = await fetch("/api/auth/privy", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ intent: props.intent, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || "Couldn’t finish signing in. Try again shortly.");
      }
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
      if (code !== "exited_auth_flow") setError("Couldn’t sign in with Privy. Try again.");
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

  async function begin() {
    setError("");
    if (wrongAccount) {
      await endPrivySession();
      return;
    }
    if (authenticated && user) await exchange(user.id);
    else login();
  }

  const label = wrongAccount ? "Sign out of this Privy account" : props.intent === "link" ? "Link Privy sign-in" :
    expectedId ? "Sign in to your Privy wallet" : "Continue with Privy";
  const contact = user?.email?.address ?? user?.google?.email ?? user?.apple?.email;

  return <div className="privy-login">
    <button type="button" className="button secondary" disabled={!ready || pending} onClick={begin}>
      {pending ? <><LoaderCircle className="spin" size={16} /> Connecting…</> : <>{label}<ArrowRight size={15} /></>}
    </button>
    {authenticated && !wrongAccount && <div className="privy-session">
      {contact && <span className="small muted wrap-content">{contact}</span>}
      <button type="button" className="text-button" onClick={endPrivySession} disabled={pending}>Use a different Privy account</button>
    </div>}
    {error && <p role="alert" className="form-message error-message">{error}</p>}
  </div>;
}
