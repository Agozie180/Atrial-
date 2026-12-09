"use server";

import { z } from "zod";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeProfileCookie, safeNext } from "@/lib/auth-paths";
import { createSupabase } from "@/lib/supabase/server";
import { email, password, timeZone, fields } from "@/lib/validation";
import { invalid, type ActionState } from "@/lib/action-state";
import { isPushEndpoint } from "@/lib/push-endpoint";

const credentials = z.object({ email, password: z.string().min(1).max(72) });
const registration = credentials.extend({
  password,
  display_name: z.string().trim().min(1, "Enter your name.").max(80),
  time_zone: timeZone,
});
const unavailable = { error: "Atrial’s authentication service is unavailable. Please try again later." };

function confirmationUrl(next: string) {
  const origin = process.env.NEXT_PUBLIC_SITE_URL || (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : "");
  if (!origin) return null;
  const url = new URL("/auth/confirm", origin);
  url.searchParams.set("next", next);
  return url.toString();
}

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const input = credentials.safeParse(fields(form, ["email", "password"]));
  if (!input.success) return invalid(input.error);
  const supabase = await createSupabase();
  if (!supabase) return unavailable;
  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error?.code === "email_not_confirmed") return { error: "Confirm your email before signing in." };
  if (error) return { error: error.status === 400 ? "Check your email and password and try again." : unavailable.error };
  redirect(safeNext(form.get("next")));
}

export async function signUp(_: ActionState, form: FormData): Promise<ActionState> {
  const input = registration.safeParse(fields(form, ["email", "password", "display_name", "time_zone"]));
  if (!input.success) return invalid(input.error);
  const supabase = await createSupabase();
  const next = safeNext(form.get("next"));
  const emailRedirectTo = confirmationUrl(next);
  if (!supabase || !emailRedirectTo) return unavailable;
  const { email, password, ...data } = input.data;
  const result = await supabase.auth.signUp({ email, password, options: { data, emailRedirectTo } });
  if (result.error?.status === 429) return { error: "Too many requests. Please wait and try again." };
  if (result.error) return { error: "We couldn’t create your account. Check your details and try again later." };
  if (result.data.session) redirect(next);
  return { message: "Check your inbox for a confirmation link. You can sign in after confirming your email." };
}

export async function requestReset(_: ActionState, form: FormData): Promise<ActionState> {
  const input = email.safeParse(form.get("email"));
  if (!input.success) return invalid(input.error);
  const supabase = await createSupabase();
  const redirectTo = confirmationUrl("/reset-password");
  if (!supabase || !redirectTo) return unavailable;
  const { error } = await supabase.auth.resetPasswordForEmail(input.data, { redirectTo });
  if (error?.status === 429) return { error: "Too many requests. Please wait before requesting another link." };
  if (error && (error.status ?? 0) >= 500) return unavailable;
  return { message: "If an account uses that email, you’ll receive a reset link shortly." };
}

export async function confirmEmail(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createSupabase();
  if (!supabase) return unavailable;
  const type = form.get("type");
  const token = z.string().min(12).max(512).safeParse(form.get("token"));
  if (!token.success || (type !== "email" && type !== "recovery" && type !== "code")) {
    return { error: "Use the link in your Atrial email to continue." };
  }
  const result = type === "code" ? await supabase.auth.exchangeCodeForSession(token.data) :
    await supabase.auth.verifyOtp({ type, token_hash: token.data });
  if (result.error) return { error: "This link has expired or has already been used. Request a new link to continue." };
  redirect(type === "recovery" ? "/reset-password" : safeNext(form.get("next")));
}

export async function updatePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const input = password.safeParse(form.get("password"));
  if (!input.success) return invalid(input.error);
  const supabase = await createSupabase();
  if (!supabase) return unavailable;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "Open your password reset link again to continue." };
  const { error } = await supabase.auth.updateUser({ password: input.data });
  if (error) return { error: "The password couldn’t be updated. Choose a new password or request a fresh link." };
  redirect("/dashboard");
}

export async function signOut(endpoint?: string) {
  const supabase = await createSupabase();
  if (supabase) {
    if (typeof endpoint === "string" && isPushEndpoint(endpoint)) {
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
    await supabase.auth.signOut({ scope: "local" });
  }
  const store = await cookies();
  store.delete(activeProfileCookie);
  for (const { name } of store.getAll()) {
    if (/^sb-.*-auth-token(?:\.\d+)?$/.test(name)) store.delete(name);
  }
  redirect("/");
}
