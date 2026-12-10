import "server-only";

const api = {
  demo: { origin: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
  pro: { origin: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
} as const;

type Tier = keyof typeof api;

export async function coinGecko(path: string, revalidate: number): Promise<unknown> {
  const configured: Tier = process.env.COINGECKO_API_TIER?.trim().toLowerCase() === "pro" ? "pro" : "demo";
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (configured === "pro" && !key) {
    console.warn("CoinGecko Pro API key is missing.");
    throw new Error("CoinGecko Pro is unconfigured");
  }

  const signal = AbortSignal.timeout(8_000);
  const endpoint = path.split("?")[0];
  async function request(tier: Tier, credential?: string) {
    const { origin, header } = api[tier];
    const headers = new Headers({ Accept: "application/json" });
    if (credential) headers.set(header, credential);
    const response = await fetch(origin + path, {
      headers, next: { revalidate }, signal, redirect: "error",
    });
    if (response.ok) return { response, tier };
    const error = await response.json().catch(() => null) as { status?: { error_code?: number } } | null;
    const code = error?.status?.error_code;
    console.warn("CoinGecko rejected a market request.", { endpoint, tier, status: response.status, code });
    return { response, tier, code };
  }

  try {
    let result = await request(configured, key);
    const responseStatus = result.response.status;
    if (key && (responseStatus === 400 || responseStatus === 401)) {
      // CoinGecko uses 10010 for a Pro key on the Demo API and 10011 for the reverse.
      if (configured === "demo" && result.code === 10010) result = await request("pro", key);
      if (configured === "pro" && result.code === 10011) result = await request("demo", key);
    }
    if (configured === "demo" && key && result.tier === "demo" && result.response.status === 401) {
      result = await request("demo");
    }
    if (result.response.ok) return await result.response.json() as unknown;
  } catch (error) {
    console.warn("CoinGecko market request could not be read.", {
      endpoint, reason: error instanceof Error ? error.name : "UnknownError",
    });
  }
  throw new Error("CoinGecko request failed");
}
