"use client";

import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { usePrivy, useUser } from "@privy-io/react-auth";
import { useCreateWallet, useWallets } from "@privy-io/react-auth/solana";
import { activeSolanaAddress, isEmbeddedSolanaWallet, isExternalSolanaWallet } from "@/lib/privy/wallet";
import { useConnectedSolanaAddresses } from "@/lib/wallet-standard";

type WalletState = {
  linkedId?: string;
  ready: boolean;
  authorized: boolean;
  address: string | null;
  hasWallet: boolean;
  embedded: boolean;
  setup: "pending" | "complete" | "failed";
  provision: () => Promise<void>;
};

const WalletContext = createContext<WalletState | null>(null);

export function AtrialWalletProvider({ linkedId, children }: { linkedId?: string; children: React.ReactNode }) {
  const { ready, authenticated, user } = usePrivy();
  const { refreshUser } = useUser();
  const { createWallet } = useCreateWallet();
  const { wallets } = useWallets();
  const connected = useConnectedSolanaAddresses();
  const [setup, setSetup] = useState<WalletState["setup"]>("pending");
  const attempted = useRef(false);
  const busy = useRef(false);
  const authorized = Boolean(ready && authenticated && linkedId && user?.id === linkedId);
  const accounts = authorized ? user?.linkedAccounts ?? [] : [];
  const hasWallet = accounts.some((account) => isEmbeddedSolanaWallet(account) || isExternalSolanaWallet(account));
  const address = activeSolanaAddress(accounts, [...connected, ...wallets.map((wallet) => wallet.address)]);
  const embedded = accounts.some((account) => account.type === "wallet" && isEmbeddedSolanaWallet(account) && account.address === address);

  async function provision() {
    if (!authorized || hasWallet || busy.current) return;
    busy.current = true;
    setSetup("pending");
    try {
      async function createPrimary() {
        const current = await refreshUser();
        if (!current || current.id !== linkedId) throw new Error("Privy account changed");
        if (!current.linkedAccounts.some((account) => isEmbeddedSolanaWallet(account) || isExternalSolanaWallet(account))) await createWallet();
      }

      // Recheck after taking the lock in case another tab just created the wallet.
      if (navigator.locks) await navigator.locks.request("atrial-solana-wallet:" + linkedId, createPrimary);
      else await createPrimary();
      setSetup("complete");
    } catch {
      setSetup("failed");
    } finally {
      busy.current = false;
    }
  }

  const provisionAfterSignIn = useEffectEvent(() => {
    if (attempted.current) return;
    attempted.current = true;
    void provision();
  });

  useEffect(() => {
    if (authorized && !hasWallet) provisionAfterSignIn();
  }, [authorized, hasWallet]);

  return <WalletContext.Provider value={{ linkedId, ready, authorized, address, hasWallet, embedded, setup, provision }}>
    {children}
  </WalletContext.Provider>;
}

export function useAtrialWallet(linkedId: string) {
  const wallet = useContext(WalletContext);
  if (!wallet) throw new Error("Atrial wallet provider is unavailable");
  return wallet.linkedId === linkedId ? wallet : { ...wallet, authorized: false, address: null };
}
