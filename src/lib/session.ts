import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeProfileCookie, authLink } from "./auth-paths";
import { authUnavailable } from "./supabase/config";
import { createSupabase } from "./supabase/server";

export class WorkspaceUnavailableError extends Error {}

const sessionResult = cache(async () => {
  const supabase = await createSupabase();
  if (!supabase) return { context: null, unavailable: false };
  const { data, error } = await supabase.auth.getUser();
  return { context: !error && data.user ? { supabase, user: data.user } : null, unavailable: authUnavailable(error) };
});

export async function session() {
  return (await sessionResult()).context;
}

export async function requireSession(next = "/dashboard") {
  const { context, unavailable } = await sessionResult();
  if (unavailable) throw new WorkspaceUnavailableError("Atrial's authentication service is temporarily unavailable.");
  if (!context) redirect(authLink("/sign-in", next));
  return context;
}

export const linkedPrivyAccount = cache(async () => {
  const { supabase, user } = await requireSession();
  return supabase.from("privy_accounts").select("privy_user_id").eq("user_id", user.id)
    .abortSignal(AbortSignal.timeout(4_000)).maybeSingle();
});

export const workspace = cache(async () => {
  const { supabase, user } = await requireSession();
  const signal = AbortSignal.timeout(7_000);
  const [profiles, membership, unread, cookieStore] = await Promise.all([
    supabase.from("care_profiles").select("*").order("kind", { ascending: false }).order("name").abortSignal(signal),
    supabase.from("caregiver_access").select("care_profile_id, permission").eq("caregiver_id", user.id).abortSignal(signal),
    supabase.from("notifications").select("id", { head: true, count: "exact" }).is("read_at", null).abortSignal(signal),
    cookies(),
  ]);
  if (profiles.error || membership.error || unread.error) throw new WorkspaceUnavailableError("Unable to load your workspace.");
  const personal = profiles.data.find((profile) => profile.kind === "self" && profile.owner_id === user.id);
  if (!personal) throw new Error("Your personal care profile is unavailable.");
  const active = profiles.data.find((profile) => profile.id === cookieStore.get(activeProfileCookie)?.value) ?? personal;
  const isOwner = active.owner_id === user.id;
  const canManage = isOwner || membership.data.some((access) => access.care_profile_id === active.id && access.permission === "manage");
  return { supabase, user, profiles: profiles.data, personal, active, isOwner, canManage, unread: unread.count ?? 0 };
});

export async function rememberProfile(id: string) {
  (await cookies()).set(activeProfileCookie, id, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 60 * 60 * 24 * 90,
  });
}

export async function refreshDoses(supabase: NonNullable<Awaited<ReturnType<typeof createSupabase>>>, id: string, upcomingDays = 0) {
  const args = upcomingDays ? { profile_id: id, upcoming_days: upcomingDays } : { profile_id: id };
  const { error } = await supabase.rpc("refresh_care_profile", args);
  if (error) throw new Error("Unable to refresh the schedule.");
}
