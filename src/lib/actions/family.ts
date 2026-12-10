"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invalid, type ActionState } from "@/lib/action-state";
import { requireSession, rememberProfile, workspace } from "@/lib/session";
import { email, fields, id, profileSchema } from "@/lib/validation";

const unavailable = { error: "This profile or invitation is unavailable. Check your access and try again." };

export async function switchProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const input = id.safeParse(form.get("profile_id"));
  const { profiles } = await workspace();
  if (!input.success || !profiles.some((profile) => profile.id === input.data)) return unavailable;
  await rememberProfile(input.data);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function saveProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const input = profileSchema.safeParse(fields(form, ["name", "relationship", "time_zone"]));
  if (!input.success) return invalid(input.error);
  const { profiles, supabase, user } = await workspace();
  const rawId = form.get("id");
  const editing = profiles.find((profile) => profile.id === rawId && profile.owner_id === user.id);
  if (rawId && !editing) return unavailable;
  if (editing?.kind !== "self" && !input.data.relationship) return { error: "Enter your relationship to this person." };
  const table = supabase.from("care_profiles");
  const query = editing
    ? table.update({ ...input.data, relationship: editing.kind === "self" ? null : input.data.relationship }).eq("id", editing.id)
    : table.insert(input.data);
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) return { error: "We couldn’t save the profile. Check the details and try again." };
  revalidatePath("/", "layout");
  redirect(editing?.kind === "self" ? "/settings?notice=saved" : "/family?notice=" + (editing ? "saved" : "added"));
}

export async function inviteCaregiver(_: ActionState, form: FormData): Promise<ActionState> {
  const input = z.object({ profile_id: id, email: z.union([z.string().trim().length(0).transform(() => null), email]),
    access_level: z.enum(["view", "manage"]) })
    .safeParse(fields(form, ["profile_id", "email", "access_level"]));
  if (!input.success) return invalid(input.error);
  const { supabase } = await requireSession("/family");
  const result = await supabase.rpc("invite_caregiver", input.data);
  if (result.error?.code === "23505") return { error: "That caregiver already has access." };
  if (result.error?.code === "22023") return { error: "Enter an email address different from your own, or leave it blank to share a link." };
  if (result.error) return unavailable;
  revalidatePath("/family");
  return { message: "Invitation created. Copy the link under Pending invitations." };
}

export async function acceptInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const input = id.safeParse(form.get("invite_id"));
  if (!input.success) return unavailable;
  const { supabase } = await requireSession("/invite/" + input.data);
  const result = await supabase.rpc("accept_caregiver_invite", { invite_id: input.data });
  if (result.error?.code === "23505") return { error: "You already have access to this profile. Open it from Family care." };
  if (result.error || !result.data) return unavailable;
  await rememberProfile(result.data);
  revalidatePath("/", "layout");
  redirect("/family?notice=accepted");
}

export async function revokeInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const input = id.safeParse(form.get("invite_id"));
  if (!input.success) return unavailable;
  const { supabase } = await requireSession("/family");
  const result = await supabase.rpc("revoke_caregiver_invite", { invite_id: input.data });
  if (result.error) return unavailable;
  revalidatePath("/", "layout");
  redirect("/family?notice=invitation-revoked");
}

export async function removeCaregiver(_: ActionState, form: FormData): Promise<ActionState> {
  const input = z.object({ profile_id: id, member_id: id }).safeParse(fields(form, ["profile_id", "member_id"]));
  if (!input.success) return unavailable;
  const { supabase } = await requireSession("/family");
  const result = await supabase.rpc("remove_caregiver", input.data);
  if (result.error) return unavailable;
  revalidatePath("/", "layout");
  redirect("/family?notice=revoked");
}
