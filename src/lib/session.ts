import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeProfileCookie, authLink } from "./auth-paths";
import { createSupabase } from "./supabase/server";

export const session = cache(async () => {
  const supabase = await createSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { supabase, user: data.user };
});

export async function requireSession(next = "/dashboard") {
  const context = await session();
  if (!context) redirect(authLink("/sign-in", next));
  return context;
}

export const workspace = cache(async () => {
  const { supabase, user } = await requireSession();
  const [profiles, membership, unread, cookieStore] = await Promise.all([
    supabase.from("care_profiles").select("*").order("kind", { ascending: false }).order("name"),
    supabase.from("caregiver_access").select("care_profile_id, permission").eq("caregiver_id", user.id),
    supabase.from("notifications").select("id", { head: true, count: "exact" }).is("read_at", null),
    cookies(),
  ]);
  if (profiles.error || membership.error || unread.error) throw new Error("Unable to load your workspace.");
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
