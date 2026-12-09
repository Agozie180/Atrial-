"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState } from "@/lib/action-state";
import { medicationHref, visitHref } from "@/lib/health-links";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { rememberProfile, requireSession, session } from "@/lib/session";
import { id } from "@/lib/validation";

const errorState = { error: "We couldn’t update notifications. Please try again." };

export async function markAllRead(): Promise<ActionState> {
  const { supabase } = await requireSession("/notifications");
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (error) return errorState;
  revalidatePath("/", "layout");
  return { message: "All notifications marked read." };
}

export async function openNotice(_: ActionState, form: FormData): Promise<ActionState> {
  const input = id.safeParse(form.get("id"));
  if (!input.success) return errorState;
  const { supabase } = await requireSession("/notifications");
  const { data, error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
    .eq("id", input.data).select("kind, care_profile_id, source_id").maybeSingle();
  if (error) return errorState;
  if (!data) {
    revalidatePath("/notifications");
    return { error: "This reminder is no longer available. Check the latest schedule." };
  }
  await rememberProfile(data.care_profile_id);
  revalidatePath("/", "layout");
  redirect(data.kind === "dose" || data.kind === "refill"
    ? medicationHref(data.kind, data.source_id) : visitHref(data.kind, data.source_id));
}

const subscriptionSchema = z.object({
  endpoint: z.string().refine(isPushEndpoint),
  expirationTime: z.number().int().min(0).max(8.64e15).nullable().optional(),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});

export async function enablePush(value: unknown): Promise<ActionState & { refreshSubscription?: boolean }> {
  const ctx = await session();
  if (!ctx) return { error: "Sign in to enable device notifications." };
  const input = subscriptionSchema.safeParse(value);
  if (!input.success) return { error: "This device’s push subscription is unsupported." };
  const { endpoint, expirationTime, keys } = input.data;
  const { error } = await ctx.supabase.from("push_subscriptions").upsert({
    endpoint, p256dh: keys.p256dh, auth_key: keys.auth,
    expiration_time: expirationTime ? new Date(expirationTime).toISOString() : null,
  }, { onConflict: "endpoint" });
  if (error?.code === "42501" || error?.code === "23505") {
    return { error: "This browser needs a fresh push subscription. Enable device push again.", refreshSubscription: true };
  }
  if (error) return { error: "This device could not be registered. Disable notifications on the device and try again." };
  return { message: "Push reminders are enabled on this device." };
}

export async function disablePush(endpoint: string): Promise<ActionState> {
  const ctx = await session();
  if (!ctx || typeof endpoint !== "string" || !isPushEndpoint(endpoint)) return errorState;
  const { error } = await ctx.supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return error ? errorState : { message: "Push reminders are disabled on this device." };
}

export async function pushEnabled(endpoint: string) {
  const ctx = await session();
  if (!ctx || typeof endpoint !== "string" || !isPushEndpoint(endpoint)) return false;
  const { data } = await ctx.supabase.from("push_subscriptions").select("id").eq("endpoint", endpoint).maybeSingle();
  return Boolean(data);
}
