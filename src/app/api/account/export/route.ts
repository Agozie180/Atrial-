import { session } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: "Open this download from Atrial Settings." }, { status: 403, headers });
  const ctx = await session();
  if (!ctx) return Response.json({ error: "Sign in to download your data." }, { status: 401, headers });
  const { error, data } = await ctx.supabase.rpc("export_my_atrial_data");
  if (error || data === null) return Response.json({ error: "The export is temporarily unavailable. Try again from Settings." }, { status: 503, headers });
  return Response.json(data, { headers: { ...headers, "Content-Disposition": 'attachment; filename="atrial-data.json"' } });
}
