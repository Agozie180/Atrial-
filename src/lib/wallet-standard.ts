"use client";

import { useSyncExternalStore } from "react";
import { getWallets } from "@wallet-standard/app";
import { StandardEvents, type StandardEventsFeature } from "@wallet-standard/features";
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

function connectedAddresses() {
  return JSON.stringify([...new Set(getBrowserWallets().flatMap((wallet) =>
    solanaAccounts(wallet.accounts).map(({ address }) => address)))].sort());
}

function subscribeAccounts(callback: () => void) {
  const registry = getWallets();
  let stops: (() => void)[] = [];
  const watch = () => {
    stops.forEach((stop) => stop());
    stops = registry.get().flatMap((wallet) => {
      const events = wallet.features[StandardEvents] as StandardEventsFeature[typeof StandardEvents] | undefined;
      return events ? [events.on("change", callback)] : [];
    });
    callback();
  };
  const register = registry.on("register", watch);
  const unregister = registry.on("unregister", watch);
  watch();
  return () => { register(); unregister(); stops.forEach((stop) => stop()); };
}

export function useConnectedSolanaAddresses(): string[] {
  const addresses = useSyncExternalStore(subscribeAccounts, connectedAddresses, () => "[]");
  return JSON.parse(addresses);
}
