"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { KeyRound } from "lucide-react";
import { mainnetChain } from "@/lib/portfolio";
import type { EarnSnapshot } from "@/lib/earn";
import { useAtrialWallet } from "./atrial-wallet-provider";
import { CareFund } from "./care-fund";
import { PrivyLogin } from "./privy-login";
import { ReceiveWallet } from "./receive-wallet";
import { EarnPanel } from "./earn-panel";

export function PrivyWalletSettings({ linkedId }: { linkedId: string | null }) {
  if (linkedId) return <LinkedWalletSettings linkedId={linkedId} />;
  return <>
    <p className="small muted">Verify your Atrial email in Privy to link your sign-in and create a Solana wallet.</p>
    <PrivyLogin intent="link" />
  </>;
}

function LinkedWalletSettings({ linkedId }: { linkedId: string }) {
  const { ready, authorized, address, hasWallet, setup, provision } = useAtrialWallet(linkedId);
  const { exportWallet } = useExportWallet();
  const { ready: walletReady } = useWallets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function openWallet() {
    if (!address || !walletReady) return;
    setBusy(true);
    setError("");
    try {
      await exportWallet({ address });
    } catch (error) {
      if (error instanceof Error && error.message === "Wallet not ready for export") setError("Privy is still connecting your wallet. Try again shortly.");
      else setError("Couldn’t open wallet export. Sign in to Privy again and retry.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="small muted" role="status">Checking your Privy wallet…</p>;
  if (!authorized) return <PrivyLogin intent="sign-in" linkedId={linkedId} next="/settings" />;
  if (!address) {
    if (hasWallet) return <p className="small muted">Atrial couldn’t identify your primary Solana wallet.</p>;
    if (setup === "pending") return <p className="small muted" role="status">Setting up your Solana wallet…</p>;
    return <>
      <p className="small muted" role="status">Couldn’t set up your Solana wallet.</p>
      <button type="button" className="button secondary" onClick={provision}>Retry wallet setup</button>
    </>;
  }

  return <>
    <ReceiveWallet key={address} address={address} trackIncoming />
    <Link className="text-link" href="/care-fund">View in Care Fund</Link>
    <details className="card-notes">
      <summary>Advanced wallet options</summary>
      <p className="small muted">Export the key to import your wallet into a compatible Solana wallet. Anyone with the key can control your wallet.</p>
      <button type="button" className="button secondary small-button" disabled={busy || !walletReady} onClick={openWallet}>
        <KeyRound size={15} /> {walletReady ? "Export private key" : "Connecting wallet for export…"}
      </button>
    </details>
    {error && <p className="form-message error-message" role="alert">{error}</p>}
  </>;
}

export function PrivyCareFund({ linkedId, ...props }: React.ComponentProps<typeof CareFund> & { linkedId: string }) {
  const { address } = useAtrialWallet(linkedId);
  const [earn, setEarn] = useState<EarnSnapshot | null>(null);
  const { signTransaction } = useSignTransaction();
  const { wallets, ready } = useWallets();
  const wallet = ready ? wallets.find((entry) => entry.address === address) : undefined;
  const sign = useCallback(async (wire: string) => {
    if (!wallet) throw new Error("Embedded wallet unavailable");
    const bytes = Uint8Array.from(atob(wire), (character) => character.charCodeAt(0));
    const { signedTransaction } = await signTransaction({ wallet, transaction: bytes, chain: mainnetChain,
      options: { uiOptions: { showWalletUIs: true } } });
    return btoa(Array.from(signedTransaction, (byte) => String.fromCharCode(byte)).join(""));
  }, [wallet, signTransaction]);
  return <>
    <CareFund {...props} embeddedAddress={address} earn={address ? earn : null} />
    {address && <div className="section-gap"><EarnPanel key={address} goals={props.goals} sign={sign} signingReady={Boolean(wallet)}
      onSnapshot={setEarn} /></div>}
  </>;
}
