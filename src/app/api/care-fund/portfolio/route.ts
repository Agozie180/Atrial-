import { z } from "zod";
import { livePortfolio, walletBalances } from "@/lib/care-fund-server";
import { isWalletAddress } from "@/lib/portfolio";
import { session } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 30;

function json(body: object, status = 200, extraHeaders?: Record<string, string>) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", ...extraHeaders } });
}

const requestBody = z.object({
  address: z.string().refine(isWalletAddress),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
});

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const configuredOrigin = site && URL.canParse(site) ? new URL(site).origin : null;
  if (origin !== new URL(request.url).origin && origin !== configuredOrigin) return json({ error: "Invalid request origin." }, 403);
  if (!origin || !request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Invalid request." }, 400);
  const ctx = await session();
  if (!ctx) return json({ error: "Sign in to view Care Fund." }, 401);
  const body = requestBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ error: "Select a valid Solana wallet and chart range." }, 400);
  const allowed = await ctx.supabase.rpc("allow_portfolio_lookup");
  if (allowed.error) return json({ error: "Care Fund is temporarily unavailable." }, 503);
  if (!allowed.data) return json({ error: "Please wait before refreshing your wallet again." }, 429, { "Retry-After": "60" });
  try {
    return json(body.data.days ? await livePortfolio(body.data.address, body.data.days) : {
      holdings: await walletBalances(body.data.address), asOf: new Date().toISOString(),
    });
  } catch {
    return json({ error: "Couldn’t read confirmed Solana balances. Try again in a moment." }, 503);
  }
}
