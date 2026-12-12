import { isWalletAddress } from "../portfolio";

type LinkedAccount = {
  type: string;
  chainType?: string | null;
  connectorType?: string | null;
  walletClientType?: string | null;
  walletIndex?: number | null;
  address?: string | null;
  verifiedAt?: number | null;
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

export function isExternalSolanaWallet(account: LinkedAccount) {
  return account.type === "wallet" && account.chainType === "solana" && account.connectorType !== "embedded" &&
    typeof account.address === "string" && isWalletAddress(account.address);
}

// Connected wallets take precedence over an automatically created embedded wallet.
// Never pick an arbitrary account when several external wallets are linked.
export function activeSolanaAddress(accounts: readonly LinkedAccount[], connected: readonly string[]) {
  const external = [...new Set(accounts.filter(isExternalSolanaWallet).map((account) => account.address!))];
  const active = external.filter((address) => connected.includes(address));
  if (active.length === 1) return active[0];
  if (external.length) return external.length === 1 ? external[0] : null;
  return primaryEmbeddedSolanaAddress(accounts);
}

export function verifiedSolanaAddress(accounts: readonly LinkedAccount[], address: string) {
  if (!isWalletAddress(address)) return null;
  if (primaryEmbeddedSolanaAddress(accounts) === address) return address;
  return accounts.some((account) => isExternalSolanaWallet(account) && account.address === address &&
    (account.verifiedAt ?? 0) > 0) ? address : null;
}
