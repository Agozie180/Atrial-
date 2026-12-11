"use client";

import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { usePrivy, useUser } from "@privy-io/react-auth";
import { useCreateWallet } from "@privy-io/react-auth/solana";
import { isEmbeddedSolanaWallet, primaryEmbeddedSolanaAddress } from "@/lib/privy/wallet";

type WalletState = {
  linkedId?: string;
  ready: boolean;
  authorized: boolean;
  address: string | null;
  hasWallet: boolean;
  setup: "pending" | "complete" | "failed";
  provision: () => Promise<void>;
};

const WalletContext = createContext<WalletState | null>(null);

export function AtrialWalletProvider({ linkedId, children }: { linkedId?: string; children: React.ReactNode }) {
  const { ready, authenticated, user } = usePrivy();
  const { refreshUser } = useUser();
  const { createWallet } = useCreateWallet();
  const [setup, setSetup] = useState<WalletState["setup"]>("pending");
  const attempted = useRef(false);
  const busy = useRef(false);
  const authorized = Boolean(ready && authenticated && linkedId && user?.id === linkedId);
  const accounts = authorized ? user?.linkedAccounts ?? [] : [];
  const hasWallet = accounts.some(isEmbeddedSolanaWallet);
  const address = primaryEmbeddedSolanaAddress(accounts);

  async function provision() {
    if (!authorized || hasWallet || busy.current) return;
    busy.current = true;
    setSetup("pending");
    try {
      async function createPrimary() {
        const current = await refreshUser();
        if (!current || current.id !== linkedId) throw new Error("Privy account changed");
        if (!current.linkedAccounts.some(isEmbeddedSolanaWallet)) await createWallet();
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

  return <WalletContext.Provider value={{ linkedId, ready, authorized, address, hasWallet, setup, provision }}>
    {children}
  </WalletContext.Provider>;
}

export function useAtrialWallet(linkedId: string) {
  const wallet = useContext(WalletContext);
  if (!wallet) throw new Error("Atrial wallet provider is unavailable");
  return wallet.linkedId === linkedId ? wallet : { ...wallet, authorized: false, address: null };
}
