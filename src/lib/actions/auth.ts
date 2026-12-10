"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth-paths";
import { clearSessionCookies, createSupabase } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/action-state";
import { isPushEndpoint } from "@/lib/push-endpoint";

const unavailable = { error: "Atrial’s authentication service is unavailable. Please try again later." };

export async function confirmEmail(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createSupabase();
  if (!supabase) return unavailable;
  const type = form.get("type");
  const token = z.string().min(12).max(512).safeParse(form.get("token"));
  if (!token.success || (type !== "email" && type !== "code")) {
    return { error: "Use the link in your Atrial email to continue." };
  }
  const result = type === "code" ? await supabase.auth.exchangeCodeForSession(token.data) :
    await supabase.auth.verifyOtp({ type, token_hash: token.data });
  if (result.error) return { error: "This confirmation link has expired or has already been used." };
  redirect(safeNext(form.get("next")));
}

export async function signOut(endpoint?: string) {
  const supabase = await createSupabase();
  if (supabase) {
    if (typeof endpoint === "string" && isPushEndpoint(endpoint)) {
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
    await supabase.auth.signOut({ scope: "local" });
  }
  await clearSessionCookies();
  redirect("/");
}
