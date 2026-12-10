"use client";

import { useSyncExternalStore } from "react";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { isWalletAddress, mainnetChain } from "./portfolio";

const emptyWallets: readonly Wallet[] = [];
const getBrowserWallets = () => getWallets().get();
const getServerWallets = () => emptyWallets;

function subscribeWallets(callback: () => void) {
  const registry = getWallets();
  const stopRegister = registry.on("register", callback);
  const stopUnregister = registry.on("unregister", callback);
  return () => { stopRegister(); stopUnregister(); };
}

export function useStandardWallets() {
  return useSyncExternalStore(subscribeWallets, getBrowserWallets, getServerWallets);
}

export function solanaAccounts(accounts: readonly WalletAccount[]) {
  return accounts.filter((account) => account.chains.includes(mainnetChain) && isWalletAddress(account.address));
}
