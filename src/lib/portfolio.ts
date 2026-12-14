import { base58 } from "@scure/base";

export const mainnetChain = "solana:mainnet";
export const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const maxHistoryDays = 90;
const quoteMaxAgeMs = 15 * 60_000;

export const assets = [
  { id: "solana", symbol: "SOL", name: "Solana", mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  { id: "usd-coin", symbol: "USDC", name: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  { id: "tether", symbol: "USDT", name: "Tether", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  { id: "jupiter-exchange-solana", symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6 },
] as const;

export type Asset = typeof assets[number];
export type AssetId = Asset["id"];
export type Duration = 7 | 30 | 90;
export type Market = { name: string; price: number | null; change24h: number | null; marketCap: number | null; updatedAt: string | null };
export type Holding = { asset: Asset; amount: string; market: Market | null; valueUsd: number | null };
export type ChartPoint = { day: string; value: number; prices: Partial<Record<AssetId, number>> };
export type Portfolio = {
  holdings: Holding[];
  pricedSubtotalUsd: number;
  estimatedUsd: number | null;
  oldestPriceAt: string | null;
  history: ChartPoint[];
  historyStatus: "available" | "unavailable" | "empty";
  asOf: string;
};

export function isWalletAddress(value: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  try {
    return base58.decode(value).length === 32;
  } catch {
    return false;
  }
}

export function decimalAmount(raw: bigint, decimals: number): string {
  if (raw < 0n) return "-" + decimalAmount(-raw, decimals);
  if (decimals === 0) return raw.toString();
  const text = raw.toString().padStart(decimals + 1, "0");
  const fraction = text.slice(-decimals).replace(/0+$/, "");
  return text.slice(0, -decimals) + (fraction ? "." + fraction : "");
}

export function freshPrice(market: Market | null | undefined, now: number) {
  const quotedAt = Date.parse(market?.updatedAt ?? "");
  return quotedAt <= now + 60_000 && quotedAt >= now - quoteMaxAgeMs ? market?.price ?? null : null;
}

export function aggregateHoldings(lamports: bigint, accounts: { mint: string; amount: string; decimals: number }[]) {
  const balances = new Map<AssetId, bigint>([["solana", lamports]]);
  const byMint = new Map<string, Asset>(assets.map((asset) => [asset.mint, asset]));
  for (const account of accounts) {
    const asset = byMint.get(account.mint);
    if (!asset) continue;
    if (asset.decimals !== account.decimals || !/^\d{1,20}$/.test(account.amount)) {
      throw new Error("Unexpected token account amount");
    }
    balances.set(asset.id, (balances.get(asset.id) ?? 0n) + BigInt(account.amount));
  }
  return assets.flatMap((asset) => {
    const balance = balances.get(asset.id) ?? 0n;
    return balance > 0n ? [{ asset, amount: decimalAmount(balance, asset.decimals) }] : [];
  });
}

export function valueHoldings(
  balances: { asset: Asset; amount: string }[],
  market: Map<string, Market>,
  now?: number,
) {
  const holdings = balances.map(({ asset, amount }) => {
    const quote = market.get(asset.id) ?? null;
    const price = now === undefined ? quote?.price ?? null : freshPrice(quote, now);
    return { asset, amount, market: quote, valueUsd: price === null ? null : Number(amount) * price };
  });
  return summarizeHoldings(holdings);
}

function summarizeHoldings(holdings: Holding[]) {
  const pricedSubtotalUsd = holdings.reduce((total, holding) => total + (holding.valueUsd ?? 0), 0);
  const estimatedUsd = holdings.every((holding) => holding.valueUsd !== null) ? pricedSubtotalUsd : null;
  const quoteTimes = holdings.map(({ market }) => Date.parse(market?.updatedAt ?? ""));
  const oldestPriceAt = estimatedUsd !== null && holdings.length > 0 && quoteTimes.every(Number.isFinite)
    ? new Date(Math.min(...quoteTimes)).toISOString() : null;
  return { holdings, pricedSubtotalUsd, estimatedUsd, oldestPriceAt };
}

export function nextQuoteExpiry(holdings: Holding[]) {
  const expiries = holdings.flatMap(({ market, valueUsd }) =>
    valueUsd === null || !market?.updatedAt ? [] : [Date.parse(market.updatedAt) + quoteMaxAgeMs + 1],
  ).filter(Number.isFinite);
  return expiries.length ? Math.min(...expiries) : null;
}

export function expirePortfolioQuotes(portfolio: Portfolio, now: number): Portfolio {
  const holdings = portfolio.holdings.map((holding) =>
    holding.valueUsd !== null && freshPrice(holding.market, now) === null
      ? { ...holding, valueUsd: null } : holding);
  return { ...portfolio, ...summarizeHoldings(holdings) };
}

export function historicalValues(
  balances: { asset: Asset; amount: string }[],
  priceSeries: Map<string, Map<string, number>>,
): ChartPoint[] {
  if (!balances.length) return [];
  const first = priceSeries.get(balances[0].asset.id);
  if (!first) return [];
  return [...first.keys()].sort().flatMap((day) => {
    const prices: ChartPoint["prices"] = {};
    let value = 0;
    for (const { asset, amount } of balances) {
      const price = priceSeries.get(asset.id)?.get(day);
      if (price === undefined) return [];
      prices[asset.id] = price;
      value += Number(amount) * price;
    }
    return [{ day, value, prices }];
  });
}

export function historyWindow(history: ChartPoint[], asOf: string, days: Duration) {
  const today = asOf.slice(0, 10);
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - days);
  const firstDay = start.toISOString().slice(0, 10);
  return history.filter(({ day }) => day >= firstDay && day < today);
}

export function goalCoverage(value: number | null, target: number) {
  return value === null ? null : { percent: value / target * 100, remaining: Math.max(0, target - value) };
}

export function historicalGoalCoverage(history: Pick<ChartPoint, "value">[], target: number) {
  if (history.length < 2) return null;
  const values = history.map(({ value }) => value);
  return {
    pricedDays: values.length,
    coveredDays: values.filter((value) => value >= target).length,
    largestGap: Math.max(0, target - Math.min(...values)),
  };
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const unitUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 8 });
export const money = (value: number) => usd.format(value);
export const unitPrice = (value: number) => value < 0.01 ? unitUsd.format(value) : usd.format(value);
export const estimatedMoney = (value: number) => value > 0 && value < 1e-8 ? "<" + unitUsd.format(1e-8) : unitPrice(value);
export const percent = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value) + "%";
