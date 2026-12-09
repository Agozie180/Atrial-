"use client";

import Link from "next/link";
import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useExportWallet } from "@privy-io/react-auth/solana";
import { KeyRound } from "lucide-react";
import { isWalletAddress } from "@/lib/portfolio";
import { CareFund } from "./care-fund";
import { PrivyLogin } from "./privy-login";

function useAtrialWallet(linkedId: string) {
  const { ready, authenticated, user } = usePrivy();
  const authorized = ready && authenticated && user?.id === linkedId;
  const wallet = authorized ? user?.linkedAccounts.find((account) =>
    account.type === "wallet" && account.chainType === "solana" &&
    account.connectorType === "embedded" && account.walletClientType === "privy" &&
    (account.walletIndex === undefined || account.walletIndex === 0) && isWalletAddress(account.address),
  ) : undefined;
  return { ready, authorized, address: wallet?.type === "wallet" ? wallet.address : null };
}

export function PrivyWalletSettings({ linkedId }: { linkedId: string | null }) {
  if (linkedId) return <LinkedWalletSettings linkedId={linkedId} />;
  return <>
    <p className="small muted">Link your Atrial email through Privy to add passwordless sign-in and a Solana wallet.</p>
    <PrivyLogin intent="link" />
  </>;
}

function LinkedWalletSettings({ linkedId }: { linkedId: string }) {
  const { ready, authorized, address } = useAtrialWallet(linkedId);
  const { createWallet } = useCreateWallet();
  const { exportWallet } = useExportWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function openWallet() {
    if (!authorized) return;
    setBusy(true);
    setError("");
    try {
      if (address) await exportWallet({ address });
      else await createWallet();
    } catch {
      setError(address ? "Couldn’t open wallet export. Sign in to Privy again and retry." : "Couldn’t create your wallet. Try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="small muted" role="status">Checking your Privy wallet…</p>;
  if (!authorized) return <PrivyLogin intent="sign-in" linkedId={linkedId} next="/settings" />;

  return <>
    {address ? <>
      <div className="wallet-address">
        <p className="small muted">Solana address</p>
        <samp className="small wrap-content">{address}</samp>
      </div>
      <Link className="text-link" href="/care-fund">View in Care Fund</Link>
      <details className="card-notes">
        <summary>Advanced wallet options</summary>
        <p className="small muted">Export the key to import your wallet into a compatible Solana wallet. Anyone with the key can control your wallet.</p>
        <button type="button" className="button secondary small-button" disabled={busy} onClick={openWallet}>
          <KeyRound size={15} /> Export private key
        </button>
      </details>
    </> : <>
      <p className="small muted">Your embedded wallet is unavailable. You can retry creating it here.</p>
      <button type="button" className="button secondary" disabled={busy} onClick={openWallet}>Create Solana wallet</button>
    </>}
    {error && <p className="form-message error-message" role="alert">{error}</p>}
  </>;
}

export function PrivyCareFund({ linkedId, ...props }: React.ComponentProps<typeof CareFund> & { linkedId: string }) {
  const { address } = useAtrialWallet(linkedId);
  return <CareFund {...props} embeddedAddress={address} />;
}
