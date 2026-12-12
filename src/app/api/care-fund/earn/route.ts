import { z } from "zod";
import { assetInfo, earnAssets, rawAmount } from "@/lib/earn";
import { EarnRequestError } from "@/lib/earn-chain";
import { earnContext, earnSnapshot, earnStatus, prepareEarn, saveEarnPreference, submitEarn } from "@/lib/earn-server";
import { isWalletAddress } from "@/lib/portfolio";
import { session } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

const id = z.uuid();
const signature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("snapshot"), scan: z.boolean().optional() }),
  z.object({ op: z.literal("preference"), asset: z.enum(["SOL", "USDC", "USDT"]), auto: z.boolean().optional(), goalId: id.nullable().optional() }),
  z.object({ op: z.literal("prepare"), id, asset: z.enum(earnAssets), action: z.enum(["deposit", "withdraw", "redeem", "send"]),
    amount: z.string().max(32).optional(), destination: z.string().refine(isWalletAddress).optional(),
    wrappedSol: z.boolean().optional(), depositSignature: signature.optional() }),
  z.object({ op: z.literal("submit"), id, wire: z.string().min(20).max(1644).regex(/^[A-Za-z0-9+/]+={0,2}$/) }),
  z.object({ op: z.literal("status"), id }),
  z.object({ op: z.literal("cancel"), id }),
]).and(z.object({ wallet: z.string().refine(isWalletAddress) }));

const json = (value: object, status = 200) => Response.json(value, { status,
  headers: { "Cache-Control": "private, no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) } });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const canonical = site && URL.canParse(site) ? new URL(site).origin : null;
  if (!origin || (origin !== new URL(request.url).origin && origin !== canonical)) return json({ error: "Invalid request origin." }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "Invalid request." }, 400);
  if (Number(request.headers.get("content-length")) > 5000) return json({ error: "Request is too large." }, 413);
  const context = await session();
  if (!context) return json({ error: "Sign in to use Care Fund." }, 401);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Review the transaction details and try again." }, 400);
  const data = parsed.data;
  try {
    const limit = await context.supabase.rpc("allow_earn_request", { request_bucket: data.op === "snapshot" || data.op === "status" ? "read" : "write" });
    if (limit.error) return json({ error: "Care Fund is temporarily unavailable." }, 503);
    if (!limit.data) return json({ error: "Please wait before trying again." }, 429);
    const ctx = await earnContext(context, data.wallet);
    switch (data.op) {
      case "snapshot": return json(await earnSnapshot(ctx, data.scan ?? false));
      case "preference": await saveEarnPreference(ctx, data.asset, data); return json({ ok: true });
      case "prepare": {
        const amount = data.amount ? rawAmount(data.amount, assetInfo(data.asset).decimals) : null;
        if (!amount && (data.amount !== undefined || data.action !== "redeem")) return json({ error: "Enter a valid asset amount." }, 400);
        return json(await prepareEarn(ctx, { ...data, amount: amount ?? undefined }));
      }
      case "submit": return json(await submitEarn(ctx, data.id, data.wire));
      case "status":
      case "cancel": return json(await earnStatus(ctx, data.id, data.op === "cancel"));
    }
  } catch (error) {
    if (error instanceof EarnRequestError) return json({ error: error.message }, error.status);
    return json({ error: "Care Fund couldn’t verify the wallet, protocol or transaction. Retry shortly." }, 503);
  }
}
