"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { KeyRound } from "lucide-react";
import { mainnetChain } from "@/lib/portfolio";
import type { WalletAccount } from "@wallet-standard/base";
import { solanaAccounts, useStandardWallets } from "@/lib/wallet-standard";
import type { EarnSnapshot, EarnTransport } from "@/lib/earn";
import { useAtrialWallet } from "./atrial-wallet-provider";
import { CareFund } from "./care-fund";
import { PrivyLogin } from "./privy-login";
import { ReceiveWallet } from "./receive-wallet";
import { EarnPanel, requestEarn } from "./earn-panel";

export function PrivyWalletSettings({ linkedId }: { linkedId: string | null }) {
  if (linkedId) return <LinkedWalletSettings linkedId={linkedId} />;
  return <>
    <p className="small muted">Verify your Atrial email in Privy to link your sign-in and create a Solana wallet.</p>
    <PrivyLogin intent="link" />
  </>;
}

function LinkedWalletSettings({ linkedId }: { linkedId: string }) {
  const { ready, authorized, address, hasWallet, embedded, setup, provision } = useAtrialWallet(linkedId);
  const { exportWallet } = useExportWallet();
  const { ready: walletReady } = useWallets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const transport = useCallback<EarnTransport>((command, signal) => {
    if (!address) throw new Error("Active wallet unavailable");
    return requestEarn({ ...command, wallet: address }, signal);
  }, [address]);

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
    if (hasWallet) return <p className="small muted">Atrial couldn’t identify a single active Solana wallet. Unlock the wallet you’re using and check its connection.</p>;
    if (setup === "pending") return <p className="small muted" role="status">Setting up your Solana wallet…</p>;
    return <>
      <p className="small muted" role="status">Couldn’t set up your Solana wallet.</p>
      <button type="button" className="button secondary" onClick={provision}>Retry wallet setup</button>
    </>;
  }

  return <>
    <ReceiveWallet key={address} address={address} trackIncoming transport={transport} />
    <Link className="text-link" href="/care-fund">View in Care Fund</Link>
    {embedded && <details className="card-notes">
      <summary>Advanced wallet options</summary>
      <p className="small muted">Export the key to import your wallet into a compatible Solana wallet. Anyone with the key can control your wallet.</p>
      <button type="button" className="button secondary small-button" disabled={busy || !walletReady} onClick={openWallet}>
        <KeyRound size={15} /> {walletReady ? "Export private key" : "Connecting wallet for export…"}
      </button>
    </details>}
    {error && <p className="form-message error-message" role="alert">{error}</p>}
  </>;
}

export function PrivyCareFund({ linkedId, ...props }: React.ComponentProps<typeof CareFund> & { linkedId: string }) {
  const { address } = useAtrialWallet(linkedId);
  return <ActiveCareFund key={address ?? "unavailable"} {...props} address={address} />;
}

function ActiveCareFund(props: React.ComponentProps<typeof CareFund>) {
  const { address } = props;
  const [earn, setEarn] = useState<EarnSnapshot | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const { signTransaction } = useSignTransaction();
  const { wallets, ready } = useWallets();
  const registry = useStandardWallets();
  const wallet = ready ? wallets.find((entry) => entry.address === address) : undefined;
  const standard = registry.find((entry) => entry.features["solana:signTransaction"] &&
    solanaAccounts(entry.accounts).some((account) => account.address === address));
  const transport = useCallback<EarnTransport>((command, signal) => {
    if (!address) throw new Error("Active wallet unavailable");
    return requestEarn({ ...command, wallet: address }, signal);
  }, [address]);
  const sign = useCallback(async (wire: string) => {
    const bytes = Uint8Array.from(atob(wire), (character) => character.charCodeAt(0));
    let signedTransaction: Uint8Array;
    if (wallet) {
      ({ signedTransaction } = await signTransaction({ wallet, transaction: bytes, chain: mainnetChain,
        options: { uiOptions: { showWalletUIs: true } } }));
    } else {
      const account = standard && solanaAccounts(standard.accounts).find((entry) => entry.address === address);
      if (!standard || !account) throw new Error("Unlock and reconnect your active wallet to approve this transaction.");
      const feature = standard.features["solana:signTransaction"] as {
        signTransaction: (input: { account: WalletAccount; transaction: Uint8Array; chain: typeof mainnetChain }) =>
          Promise<readonly { signedTransaction: Uint8Array }[]>;
      };
      const [signed] = await feature.signTransaction({ account, transaction: bytes, chain: mainnetChain });
      if (!signed) throw new Error("Wallet approval was cancelled.");
      signedTransaction = signed.signedTransaction;
    }
    return btoa(Array.from(signedTransaction, (byte) => String.fromCharCode(byte)).join(""));
  }, [address, standard, wallet, signTransaction]);
  return <>
    <CareFund {...props} earn={earn} transport={address ? transport : undefined}
      onRefresh={() => setRefreshVersion((value) => value + 1)} />
    {address && <div className="section-gap"><EarnPanel goals={props.goals} sign={sign} signingReady={Boolean(wallet || standard)}
      transport={transport} refreshVersion={refreshVersion} onSnapshot={setEarn} /></div>}
  </>;
}
