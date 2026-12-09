"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invalid, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/session";
import { fields, goalSchema, id } from "@/lib/validation";

const errorState = { error: "We couldn’t save the goal. Please try again." };

export async function saveGoal(_: ActionState, form: FormData): Promise<ActionState> {
  const input = goalSchema.safeParse(fields(form, ["name", "target_usd", "target_date"]));
  if (!input.success) return invalid(input.error);
  const item = z.union([id, z.literal(null)]).safeParse(form.get("id"));
  if (!item.success) return errorState;
  const { supabase } = await requireSession("/care-fund");
  const table = supabase.from("savings_goals");
  const query = item.data ? table.update(input.data).eq("id", item.data) : table.insert(input.data);
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) return errorState;
  revalidatePath("/care-fund");
  redirect("/care-fund?notice=" + (item.data ? "saved" : "added"));
}

export async function deleteGoal(_: ActionState, form: FormData): Promise<ActionState> {
  const entry = id.safeParse(form.get("id"));
  if (!entry.success) return errorState;
  const { supabase } = await requireSession("/care-fund");
  const result = await supabase.from("savings_goals").delete().eq("id", entry.data).select("id").maybeSingle();
  if (result.error || !result.data) return errorState;
  revalidatePath("/care-fund");
  redirect("/care-fund?notice=removed");
}
