"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { authLink, isInternalAccountEmail, safeNext } from "@/lib/auth-paths";
import { privyAppId } from "@/lib/privy/config";
import { localEmailOrigin } from "@/lib/supabase/config";
import { clearSessionCookies, createSupabase } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/action-state";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { email } from "@/lib/validation";

const unavailable = { error: "Atrial’s authentication service is unavailable. Please try again later." };

export async function requestLocalEmailLink(_: ActionState, form: FormData): Promise<ActionState> {
  const origin = localEmailOrigin();
  if (!origin || privyAppId()) return unavailable;
  const address = email.safeParse(form.get("email"));
  if (!address.success || isInternalAccountEmail(address.data)) return { error: "Enter a valid email address." };
  const intent = form.get("intent");
  if (intent !== "sign-in" && intent !== "sign-up") return unavailable;

  const supabase = await createSupabase();
  if (!supabase) return unavailable;
  const next = safeNext(form.get("next"));
  const { error } = await supabase.auth.signInWithOtp({
    email: address.data,
    options: {
      shouldCreateUser: intent === "sign-up",
      emailRedirectTo: new URL(authLink("/auth/confirm", next), origin).href,
    },
  });
  if (error?.status === 429) return { error: "Wait a minute before requesting another email." };
  if (error?.code === "otp_disabled" && intent === "sign-in") return { error: "Create a local account for this email first." };
  if (error) return { error: "Couldn’t send the email. Check that local Supabase and Mailpit are running." };
  return { message: "Email sent. Open the message in the local inbox in this browser." };
}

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

export async function signOut(endpoint?: string, next?: string) {
  const supabase = await createSupabase();
  if (supabase) {
    if (typeof endpoint === "string" && isPushEndpoint(endpoint)) {
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
    await supabase.auth.signOut({ scope: "local" });
  }
  await clearSessionCookies();
  redirect(next ? authLink("/sign-in", next) : "/");
}
