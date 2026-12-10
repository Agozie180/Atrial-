import { afterEach, describe, expect, it, vi } from "vitest";
import { coinGecko } from "../../src/lib/coingecko";

vi.mock("server-only", () => ({}));

const path = "/coins/markets?vs_currency=usd&ids=solana";
const demo = "https://api.coingecko.com/api/v3" + path;
const pro = "https://pro-api.coingecko.com/api/v3" + path;
const key = "test-market-key";

function simulateRequest(...responses: Response[]) {
  vi.stubEnv("COINGECKO_API_TIER", "demo");
  vi.stubEnv("COINGECKO_API_KEY", key);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const fetcher = vi.fn<typeof fetch>();
  for (const response of responses) fetcher.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CoinGecko API integration", () => {
  it.each([
    { tier: "demo", correctTier: "pro", endpoints: [demo, pro], code: 10010, status: 401 },
    { tier: "pro", correctTier: "demo", endpoints: [pro, demo], code: 10011, status: 400 },
  ])("uses the official $correctTier API when CoinGecko rejects the $tier tier", async ({ tier, correctTier, endpoints, code, status }) => {
    const prices = [{ id: "solana", current_price: 5 }];
    const fetcher = simulateRequest(
      Response.json({ status: { error_code: code } }, { status }),
      Response.json(prices),
    );
    vi.stubEnv("COINGECKO_API_TIER", tier);
    await expect(coinGecko(path, 60)).resolves.toEqual(prices);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(endpoints);
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get(`x-cg-${tier}-api-key`)).toBe(key);
    expect(new Headers(fetcher.mock.calls[1][1]?.headers).get(`x-cg-${correctTier}-api-key`)).toBe(key);
  });

  it("uses the public Demo option when the Demo credential is rejected", async () => {
    const fetcher = simulateRequest(Response.json({ error: "Invalid credential" }, { status: 401 }), Response.json([]));
    await expect(coinGecko(path, 60)).resolves.toEqual([]);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([demo, demo]);
    expect(new Headers(fetcher.mock.calls[1][1]?.headers).has("x-cg-demo-api-key")).toBe(false);
  });

  it.each([403, 429])("preserves access and quota failures with status %s", async status => {
    const fetcher = simulateRequest(Response.json({ error: "Restricted" }, { status }));
    await expect(coinGecko(path, 60)).rejects.toThrow("CoinGecko request failed");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
