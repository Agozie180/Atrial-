import { isWalletAddress } from "../portfolio";

type LinkedAccount = {
  type: string;
  chainType?: string | null;
  connectorType?: string | null;
  walletClientType?: string | null;
  walletIndex?: number | null;
  address?: string | null;
};

export function isEmbeddedSolanaWallet(account: LinkedAccount) {
  return account.type === "wallet" && account.chainType === "solana" && account.connectorType === "embedded" &&
    (account.walletClientType === "privy" || account.walletClientType === "privy-v2");
}

export function primaryEmbeddedSolanaAddress(accounts: readonly LinkedAccount[]) {
  const addresses = new Set(accounts.filter((account) => isEmbeddedSolanaWallet(account) && (account.walletIndex ?? 0) === 0)
    .map(({ address }) => address).filter((address): address is string => typeof address === "string" && isWalletAddress(address)));
  return addresses.size === 1 ? [...addresses][0] : null;
}
