"use client";

import { PrivyProvider, type PrivyClientConfig } from "@privy-io/react-auth";
import { defaultSolanaRpcsPlugin, toSolanaWalletConnectors } from "@privy-io/react-auth/solana";

const config: PrivyClientConfig = {
  appearance: {
    theme: "#FFFFFF",
    accentColor: "#E10600",
    landingHeader: "Connect a Solana wallet",
    walletChainType: "solana-only",
    walletList: ["phantom", "solflare", "detected_solana_wallets", "wallet_connect_qr_solana"],
  },
  externalWallets: { solana: { connectors: toSolanaWalletConnectors({ shouldAutoConnect: false }) } },
  embeddedWallets: { solana: { createOnLogin: "all-users" } },
  plugins: [defaultSolanaRpcsPlugin()],
};

export function AtrialPrivyProvider({ appId, children }: { appId: string; children: React.ReactNode }) {
  return <PrivyProvider appId={appId} config={config}>{children}</PrivyProvider>;
}
