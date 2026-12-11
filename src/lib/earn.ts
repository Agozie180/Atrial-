import type { EarnAction, EarnAsset, EarnFailure, EarnStatus, EarnTransaction } from "./database.types";
import { assets, decimalAmount } from "./portfolio";

export const earnAssets = ["SOL", "USDC", "USDT", "JUP"] as const;
export const earnResubmitDelayMs = 14_000;
export type LendingAsset = Exclude<EarnAsset, "JUP">;
export const lendingProgram = "jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9";
export const liquidityProgram = "jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC";
export const receiptMints = {
  SOL: "2uQsyo1fXXQkDtcpXnLofWy88PxcvnfH2L8FPSE62FVU",
  USDC: "9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D",
  USDT: "Cmn4v2wipYV41dkakDvCgFJpxhtaaKt11NyWV8pjSE8A",
} as const;
export const lendingMarkets = {
  SOL: { account: "BeAqbxfrcXmzEYT2Ra62oW2MqkuFDHaCtps47Mzg6Zj3", vault: "5JP5zgYCb9W37QQLgAHRHuinFLrKt87akDY1CgZoTPzr" },
  USDC: { account: "2vVYHYM8VYnvZqQWpTJSj8o8DBf1wM8pVs3bsTgYZiqJ", vault: "BmkUoKMFYBxNSzWXyUjyMJjMAaVz4d8ZnxwwmhDCUXFB" },
  USDT: { account: "F7tLdeF2YZZex9MR8HgGggyFiz7UU2UgUube2tmfwNPE", vault: "4HTRHjdgy4VSVRcsumuzVFCgWywNhjGsD5oG3kqAt5vo" },
} as const;
export const assetInfo = (symbol: EarnAsset) => assets.find((asset) => asset.symbol === symbol)!;
export const displayAmount = (raw: string, asset: EarnAsset) => decimalAmount(BigInt(raw), assetInfo(asset).decimals);
const u64Max = 18_446_744_073_709_551_615n;
const maxApyAge = 5 * 60_000;

export function rawAmount(value: string, decimals: number) {
  if (!/^\d{1,20}(?:\.\d{1,9})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) return null;
  const amount = BigInt(whole + fraction.padEnd(decimals, "0"));
  return amount > 0n && amount <= u64Max ? amount : null;
}

export type EarnRate = { variableApy: number; includesRewards: boolean; checkedAt: string };
export function recentApy(rate: EarnRate | null, now: number) {
  const checked = Date.parse(rate?.checkedAt ?? "");
  return checked <= now && checked >= now - maxApyAge ? rate : null;
}

export function earnFlags(env: Record<string, string | undefined>) {
  return { deposits: env.CARE_FUND_EARN_ENABLED === "1" && env.CARE_FUND_EARN_PAUSE_DEPOSITS !== "1",
    auto: env.CARE_FUND_EARN_AUTO_APPROVALS === "1", sends: env.CARE_FUND_SEND_ENABLED === "1" };
}

export function transactionState(current: EarnStatus, chain: "success" | "failure" | "unknown", expired: boolean): EarnStatus {
  if (current === "pending" && chain !== "unknown") return chain === "success" ? "confirmed" : "failed";
  if ((current === "prepared" || current === "pending") && expired) return "expired";
  return current;
}

type LedgerMovement = Pick<EarnTransaction, "action" | "status" | "actual_assets" | "actual_shares">;
export function earningsFor(movements: LedgerMovement[], walletShares: bigint, currentValue: bigint) {
  let shares = 0n;
  let principal = 0n;
  let realised = 0n;
  for (const row of movements) {
    if (row.status !== "confirmed" || row.action === "send") continue;
    if (!row.actual_assets || !row.actual_shares) return null;
    const assets = BigInt(row.actual_assets);
    const delta = BigInt(row.actual_shares);
    if (delta <= 0n) return null;
    if (row.action === "deposit") { shares += delta; principal += assets; }
    else {
      if (delta > shares) return null;
      const basis = principal * delta / shares;
      principal -= basis;
      realised += assets - basis;
      shares -= delta;
    }
  }
  if (shares !== walletShares) return null;
  return { principal: principal.toString(), realised: realised.toString(), unrealised: (currentValue - principal).toString(),
    total: (realised + currentValue - principal).toString() };
}

export type EarnPosition = {
  asset: EarnAsset;
  walletAmount: string;
  wrappedSol?: string;
  nativeSendLimit?: string;
  depositLimit: string | null;
  shares: string;
  earningAmount: string | null;
  earningUsd: number | null;
  earned: ReturnType<typeof earningsFor>;
  earnedUsd: number | null;
  rate: EarnRate | null;
  maxRedeem: string | null;
  optedIn: boolean;
  auto: boolean;
  goalId: string | null;
  suggestion: { signature: string; amount: string } | null;
};

export type EarnReview = {
  id: string; asset: EarnAsset; action: EarnAction; status: EarnStatus; destination: string;
  expectedAssets: string; expectedShares: string; feeLamports: string; minimumSol: string;
  signature: string | null; failure: EarnFailure | null; wire: string | null; wrappedSol: boolean;
};

export type EarnCommand =
  | { op: "snapshot"; scan?: boolean }
  | { op: "preference"; asset: EarnAsset; auto?: boolean; goalId?: string | null }
  | { op: "prepare"; id: string; asset: EarnAsset; action: EarnAction; amount?: string; destination?: string; wrappedSol?: boolean; depositSignature?: string }
  | { op: "submit"; id: string; wire: string }
  | { op: "status" | "cancel"; id: string };
export type EarnTransport = (command: EarnCommand, signal?: AbortSignal) => Promise<unknown>;

export class EarnResponseError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function submitEarnApproval(transport: EarnTransport, id: string, wire: string, signal?: AbortSignal) {
  try {
    return await transport({ op: "submit", id, wire }, signal) as EarnReview;
  } catch (failure) {
    if (signal?.aborted) return null;
    const latest = await transport({ op: "status", id }, signal).catch(() => null) as EarnReview | null;
    if (latest && latest.status !== "prepared") return latest;
    if (latest && failure instanceof EarnResponseError && failure.status >= 400 && failure.status < 500 &&
        failure.status !== 408 && failure.status !== 429) {
      throw failure;
    }
    return null;
  }
}

export type EarnSnapshot = {
  positions: EarnPosition[]; flags: ReturnType<typeof earnFlags>; latest: EarnReview | null;
  deposits: { asset: EarnAsset; signature: string; amount: string; slot: number }[];
  asOf: string;
  scanIncomplete: boolean;
};
