"use client";

import { PrivyProvider, type PrivyClientConfig } from "@privy-io/react-auth";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";

const config: PrivyClientConfig = {
  appearance: {
    theme: "light",
    accentColor: "#902740",
    walletChainType: "solana-only",
    walletList: ["phantom", "solflare", "detected_solana_wallets", "wallet_connect_qr_solana"],
  },
  externalWallets: { solana: { connectors: toSolanaWalletConnectors({ shouldAutoConnect: false }) } },
  embeddedWallets: { solana: { createOnLogin: "all-users" } },
};

export function AtrialPrivyProvider({ appId, children }: { appId: string; children: React.ReactNode }) {
  return <PrivyProvider appId={appId} config={config}>{children}</PrivyProvider>;
}
