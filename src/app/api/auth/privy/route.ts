import { z } from "zod";
import { exchangePrivySession } from "@/lib/privy/server";
import { createSupabase } from "@/lib/supabase/server";
import { timeZone } from "@/lib/validation";

export const runtime = "nodejs";

const exchange = z.object({
  intent: z.enum(["sign-in", "link", "sync-email"]),
  timeZone: timeZone.catch("UTC"),
  googleAccessToken: z.string().min(1).max(4096).regex(/^\S+$/).optional().catch(undefined),
});

function json(status: number, error?: string) {
  return Response.json(error ? { error } : { ok: true }, { status,
    headers: { "Cache-Control": "private, no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const configuredOrigin = siteUrl && URL.canParse(siteUrl) ? new URL(siteUrl).origin : null;
  if (!origin || (origin !== new URL(request.url).origin && origin !== configuredOrigin)) {
    return json(403, "Invalid request origin.");
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return json(400, "Invalid request.");
  }
  const auth = request.headers.get("authorization");
  const token = auth?.match(/^Bearer ([A-Za-z0-9_.-]{1,4096})$/)?.[1];
  if (!token) return json(401, "Sign in with Privy to continue.");
  const input = exchange.safeParse(await request.json().catch(() => null));
  if (!input.success) return json(400, "Invalid request.");

  try {
    const supabase = await createSupabase();
    if (supabase) {
      const { data: { user } } = await supabase.auth.getUser();
      const result = await exchangePrivySession(token, input.data, supabase, user);
      return json(result.status, result.error);
    }
  } catch {
    // Credentials, upstream response bodies and one-time hashes stay out of the response and logs.
  }
  return json(503, "Privy sign-in is temporarily unavailable. Try again shortly.");
}
