import { describe, expect, it } from "vitest";
import { aggregateHoldings, assets, decimalAmount, estimatedMoney, goalCoverage, historicalGoalCoverage, historicalValues, historyWindow, isWalletAddress, valueHoldings } from "../../src/lib/portfolio";
import { goalSchema } from "../../src/lib/validation";
import { walletBrowseLinks } from "../../src/lib/wallet-links";

const market = { name: "Solana", price: 100, change24h: null, marketCap: null, updatedAt: null };

describe("Care Fund calculations", () => {
  it("validates saved amounts as non-negative USD values and keeps older forms compatible", () => {
    const goal = { name: "Check-up", target_usd: "100", target_date: "" };
    expect(goalSchema.parse(goal).saved_usd).toBeUndefined();
    expect(goalSchema.parse({ ...goal, saved_usd: "" }).saved_usd).toBe(0);
    expect(goalSchema.parse({ ...goal, saved_usd: "125.50" }).saved_usd).toBe(125.5);
    expect(goalSchema.safeParse({ ...goal, saved_usd: "-1" }).success).toBe(false);
    expect(goalSchema.safeParse({ ...goal, saved_usd: "1.005" }).success).toBe(false);
  });

  it("checks Solana address encoding and aggregates exact balances by mint", () => {
    expect(isWalletAddress(assets[1].mint)).toBe(true);
    expect(isWalletAddress("0".repeat(44))).toBe(false);
    expect(isWalletAddress("1".repeat(44))).toBe(false);
    expect(decimalAmount(12345678901234567890n, 9)).toBe("12345678901.23456789");
    const [sol, usdc] = aggregateHoldings(1_000_000_001n, [
      { mint: assets[0].mint, amount: "500000000", decimals: 9 },
      { mint: assets[1].mint, amount: "10000000", decimals: 6 },
      { mint: assets[1].mint, amount: "531000", decimals: 6 },
      { mint: "unrecognised", amount: "9999999999", decimals: 6 },
    ]);
    expect(sol.amount).toBe("1.500000001");
    expect(usdc.amount).toBe("10.531");
  });

  it("withholds complete valuation and goal coverage when any held token is unpriced", () => {
    const balances = aggregateHoldings(2_000_000_000n, [{ mint: assets[1].mint, amount: "1000000", decimals: 6 }]);
    const incomplete = valueHoldings(balances, new Map([["solana", market]]));
    expect(incomplete.pricedSubtotalUsd).toBe(200);
    expect(incomplete.estimatedUsd).toBeNull();
    expect(goalCoverage(incomplete.estimatedUsd, 300)).toBeNull();
    const valued = valueHoldings(balances, new Map([["solana", market], ["usd-coin", { ...market, price: 1 }]]));
    expect(goalCoverage(valued.estimatedUsd, 300)).toEqual({ percent: 67, remaining: 99 });
  });

  it("reports the oldest quote timestamp only when every priced holding has one", () => {
    const balances = [{ asset: assets[0], amount: "2" }, { asset: assets[1], amount: "10" }];
    const quotes = new Map([
      ["solana", { ...market, updatedAt: "2026-12-09T15:20:00Z" }],
      ["usd-coin", { ...market, price: 1, updatedAt: "2026-12-09T15:15:00Z" }],
    ]);
    expect(valueHoldings(balances, quotes).oldestPriceAt).toBe("2026-12-09T15:15:00.000Z");
    expect(valueHoldings(balances, new Map([["solana", market]])).oldestPriceAt).toBeNull();
    expect(valueHoldings(balances, new Map([["solana", market], ["usd-coin", { ...market, price: 1 }]])).oldestPriceAt).toBeNull();
  });

  it("values today’s holdings only on days with a real price for every holding", () => {
    const balances = [{ asset: assets[0], amount: "2" }, { asset: assets[1], amount: "10" }];
    const series = new Map([
      ["solana", new Map([["2026-04-01", 120], ["2026-04-02", 130]])],
      ["usd-coin", new Map([["2026-04-02", 0.99]])],
    ]);
    expect(historicalValues(balances, series)).toEqual([{ day: "2026-04-02", value: 269.9, prices: { solana: 130, "usd-coin": 0.99 } }]);
  });

  it("uses complete UTC days for each chart range", () => {
    const history = ["2026-03-24", "2026-03-25", "2026-03-31", "2026-04-01"].map((day) => ({ day, value: 100, prices: { solana: 100 } }));
    expect(historyWindow(history, "2026-04-01T00:01:05.000Z", 7).map(({ day }) => day)).toEqual(["2026-03-25", "2026-03-31"]);
    expect(historyWindow(history, "2026-04-01T00:01:05.000Z", 90)).toHaveLength(3);
  });

  it("counts priced days that covered the cost, including an exact match", () => {
    const prices = [110, 125, 132].map((value, index) => ({ day: "2026-04-0" + (index + 1), value }));
    expect(historicalGoalCoverage(prices, 125)).toEqual({ pricedDays: 3, coveredDays: 2, largestGap: 15 });
    expect(historicalGoalCoverage(prices.slice(0, 1), 125)).toBeNull();
    expect(historicalGoalCoverage(prices, 100)?.largestGap).toBe(0);
  });

  it("keeps a positive balance visible even when its estimated value is below one cent", () => {
    expect(estimatedMoney(0.00000006)).toBe("$0.00000006");
    expect(estimatedMoney(0.0000000004)).toBe("<$0.00000001");
    expect(estimatedMoney(0)).toBe("$0.00");
  });
});

describe("mobile wallet links", () => {
  it("opens the canonical Care Fund URL using each wallet's browse link", () => {
    const links = walletBrowseLinks("https://atrial.example/settings?ignore=1");
    const destination = encodeURIComponent("https://atrial.example/care-fund");
    const ref = encodeURIComponent("https://atrial.example");
    expect(links).toEqual([
      { name: "Phantom", href: `https://phantom.com/ul/browse/${destination}?ref=${ref}` },
      { name: "Solflare", href: `https://solflare.com/ul/v1/browse/${destination}?ref=${ref}` },
    ]);
    expect(walletBrowseLinks("http://localhost:3000")).toEqual([]);
    expect(walletBrowseLinks("not-a-url")).toEqual([]);
  });
});
