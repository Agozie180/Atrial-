"use client";

import { PrivyProvider } from "@privy-io/react-auth";

export function AtrialPrivyProvider({ appId, children }: { appId: string; children: React.ReactNode }) {
  return <PrivyProvider appId={appId} config={{
    loginMethods: ["email", "google", "apple"],
    appearance: { theme: "light", accentColor: "#247656" },
    embeddedWallets: { solana: { createOnLogin: "all-users" } },
  }}>{children}</PrivyProvider>;
}
