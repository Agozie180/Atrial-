import "server-only";
import { isLosslessNumber, parse } from "lossless-json";
import { z } from "zod";
import { aggregateHoldings, assets, historicalValues, historyWindow, maxHistoryDays, tokenProgram, valueHoldings, type Duration, type Market, type Portfolio } from "./portfolio";

const rpcEnvelope = z.object({ jsonrpc: z.literal("2.0"), id: z.literal("atrial"), result: z.unknown() });
const mainnetGenesis = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
let confirmedMainnet: Promise<void> | undefined;
const tokenAccounts = z.object({
  value: z.array(z.object({
    account: z.object({
      owner: z.literal(tokenProgram),
      data: z.object({
        parsed: z.object({
          info: z.object({
            mint: z.string(),
            owner: z.string(),
            tokenAmount: z.object({ amount: z.string(), decimals: z.number().int() }),
          }),
        }),
      }),
    }),
  })),
});

async function solanaRpc(method: string, params: unknown[], lossless = false) {
  const response = await fetch(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "atrial", method, params }),
    signal: AbortSignal.timeout(10_000), cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new Error("Solana RPC unavailable");
  return rpcEnvelope.parse(lossless ? parse(await response.text()) : await response.json()).result;
}

async function walletBalances(address: string) {
  confirmedMainnet ??= solanaRpc("getGenesisHash", []).then((hash) => {
    if (hash !== mainnetGenesis) throw new Error("A Solana mainnet RPC endpoint is required");
  }).catch((error: unknown) => {
    confirmedMainnet = undefined;
    throw error;
  });
  await confirmedMainnet;
  const [native, tokens] = await Promise.all([
    solanaRpc("getBalance", [address, { commitment: "confirmed" }], true),
    solanaRpc("getTokenAccountsByOwner", [address, { programId: tokenProgram }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const value = z.object({ value: z.unknown() }).parse(native).value;
  if (!isLosslessNumber(value) || !/^\d{1,20}$/.test(value.value)) throw new Error("Invalid SOL balance");
  const accounts = tokenAccounts.parse(tokens).value.map(({ account }) => {
    const { mint, owner, tokenAmount } = account.data.parsed.info;
    if (owner !== address) throw new Error("Invalid token account owner");
    return { mint, ...tokenAmount };
  });
  return aggregateHoldings(BigInt(value.value), accounts);
}

async function coinGecko(path: string, revalidate: number) {
  const pro = process.env.COINGECKO_API_TIER === "pro";
  const base = pro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const key = process.env.COINGECKO_API_KEY;
  if (pro && !key) throw new Error("CoinGecko Pro is unconfigured");
  const headers = new Headers({ Accept: "application/json" });
  if (key) headers.set(pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key", key);
  const response = await fetch(base + path, {
    headers, next: { revalidate }, signal: AbortSignal.timeout(8000), redirect: "error",
  });
  if (!response.ok) throw new Error("CoinGecko request failed");
  return response.json() as Promise<unknown>;
}

const marketItem = z.object({
  id: z.string(), name: z.string(), current_price: z.number().positive().nullable(),
  price_change_percentage_24h: z.number().nullable(), market_cap: z.number().nonnegative().nullable(),
  last_updated: z.iso.datetime({ offset: true }).nullable(),
});

async function spotQuotes() {
  const ids = assets.map((asset) => asset.id).join(",");
  const path = "/coins/markets?vs_currency=usd&ids=" + encodeURIComponent(ids) + "&precision=full";
  const data = z.array(z.unknown()).parse(await coinGecko(path, 60));
  const quotes = new Map<string, Market>();
  for (const row of data) {
    const parsed = marketItem.safeParse(row);
    if (!parsed.success) continue;
    const { id, name, current_price, price_change_percentage_24h, market_cap, last_updated } = parsed.data;
    quotes.set(id, { name, price: current_price, change24h: price_change_percentage_24h, marketCap: market_cap, updatedAt: last_updated });
  }
  return quotes;
}

async function dailyPrices(id: string) {
  // CoinGecko uses daily UTC granularity automatically for windows longer than 90 days.
  const path = "/coins/" + id + "/market_chart?vs_currency=usd&days=" + (maxHistoryDays + 1);
  const data = z.object({ prices: z.array(z.tuple([z.number().int().positive(), z.number().positive()])) })
    .parse(await coinGecko(path, 3600));
  const daysByPrice = new Map<string, number>();
  for (const [timestamp, price] of data.prices) {
    if (timestamp % 86_400_000 === 0) daysByPrice.set(new Date(timestamp).toISOString().slice(0, 10), price);
  }
  return daysByPrice;
}

export async function livePortfolio(address: string, days: Duration): Promise<Portfolio> {
  const balances = await walletBalances(address);
  const asOf = new Date().toISOString();
  if (!balances.length) {
    return { ...valueHoldings([], new Map()), history: [], historyStatus: "empty", asOf };
  }
  const [market, samples] = await Promise.all([
    spotQuotes().catch(() => new Map<string, Market>()),
    Promise.allSettled(balances.map(async ({ asset }) => [asset.id, await dailyPrices(asset.id)] as const)),
  ]);
  const prices = new Map(samples.flatMap((result) => result.status === "fulfilled" ? [result.value] : []));
  const history = historyWindow(historicalValues(balances, prices), asOf, days);
  return {
    ...valueHoldings(balances, market), history, asOf,
    historyStatus: history.length >= 2 ? "available" : "unavailable",
  };
}
