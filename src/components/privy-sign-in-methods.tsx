"use client";

import { useState } from "react";
import { useLinkAccount, usePrivy } from "@privy-io/react-auth";
import { exchangePrivyAccount } from "@/lib/privy/client";

export function PrivySignInMethods({ linkedId, needsEmail }: { linkedId: string; needsEmail: boolean }) {
  const { ready, authenticated, user } = usePrivy();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const ownsSession = ready && authenticated && user?.id === linkedId;

  async function saveEmail() {
    setBusy(true);
    setError("");
    try {
      await exchangePrivyAccount("sync-email");
      window.location.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t save your email. Try again.");
      setBusy(false);
    }
  }

  const { linkEmail, linkWallet } = useLinkAccount({
    onSuccess: ({ user: account, linkMethod }) => {
      if (account.id !== linkedId) return;
      if (linkMethod === "email" && needsEmail) void saveEmail();
      else setMessage("Sign-in method linked.");
    },
    onError: (code) => {
      if (code !== "exited_auth_flow") setError("Couldn’t link this sign-in method. Try again.");
    },
  });

  if (!ownsSession || !user) return null;

  function add(action: () => void) {
    setMessage("");
    setError("");
    action();
  }

  const hasWallet = user.linkedAccounts.some((account) => account.type === "wallet" &&
    account.chainType === "solana" && account.connectorType !== "embedded");

  return <details className="card-notes" open={needsEmail || undefined}>
    <summary>Link sign-in methods</summary>
    {needsEmail && <p className="small muted">Verify your email to accept Family Care invitations.</p>}
    <div className="wallet-controls">
      {!user.email && <button type="button" className="button secondary small-button" disabled={busy}
        onClick={() => add(linkEmail)}>{needsEmail ? "Verify email" : "Link email"}</button>}
      {needsEmail && user.email && <button type="button" className="button secondary small-button" disabled={busy}
        onClick={saveEmail}>{busy ? "Saving…" : "Save verified email"}</button>}
      {!hasWallet && <button type="button" className="button secondary small-button" disabled={busy}
        onClick={() => add(() => linkWallet({ walletChainType: "solana-only" }))}>Link Solana wallet</button>}
    </div>
    {message && <p className="small muted" role="status">{message}</p>}
    {error && <p className="form-message error-message" role="alert">{error}</p>}
  </details>;
}
