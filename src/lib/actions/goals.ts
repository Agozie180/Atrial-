"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invalid, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/session";
import { fields, goalSchema, goalSourceSchema, id } from "@/lib/validation";

const errorState = { error: "We couldn’t save the goal. Please try again." };

export async function saveGoal(_: ActionState, form: FormData): Promise<ActionState> {
  const input = goalSchema.safeParse({
    ...fields(form, ["name", "target_usd", "target_date"]),
    saved_usd: form.get("saved_usd") ?? undefined,
  });
  if (!input.success) return invalid(input.error);
  const item = z.union([id, z.literal(null)]).safeParse(form.get("id"));
  const source = form.has("source") || form.has("kind") ? goalSourceSchema.safeParse(fields(form, ["source", "kind"])) : null;
  if (!item.success || (source && (!source.success || item.data))) return errorState;
  const { supabase } = await requireSession("/care-fund");
  const table = supabase.from("savings_goals");
  const link = source?.success ? {
    appointment_id: source.data.kind === "appointment" ? source.data.source : null,
    medical_test_id: source.data.kind === "test" ? source.data.source : null,
  } : {};
  const query = item.data ? table.update(input.data).eq("id", item.data) : table.insert({ ...input.data, ...link });
  const result = await query.select("id").maybeSingle();
  if (result.error?.code === "23505" && source?.success) {
    const column = source.data.kind === "appointment" ? "appointment_id" : "medical_test_id";
    const existing = await table.select("id").eq(column, source.data.source).maybeSingle();
    if (existing.data) redirect("/care-fund?edit=" + existing.data.id);
  }
  if (result.error || !result.data) return errorState;
  revalidatePath("/care-fund");
  revalidatePath("/dashboard");
  if (source?.success) revalidatePath(source.data.kind === "appointment" ? "/appointments" : "/tests");
  redirect("/care-fund?notice=" + (item.data ? "saved" : "added"));
}

export async function deleteGoal(_: ActionState, form: FormData): Promise<ActionState> {
  const entry = id.safeParse(form.get("id"));
  if (!entry.success) return errorState;
  const { supabase } = await requireSession("/care-fund");
  const result = await supabase.from("savings_goals").delete().eq("id", entry.data).select("appointment_id,medical_test_id").maybeSingle();
  if (result.error || !result.data) return errorState;
  revalidatePath("/care-fund");
  revalidatePath("/dashboard");
  if (result.data.appointment_id) revalidatePath("/appointments");
  if (result.data.medical_test_id) revalidatePath("/tests");
  redirect("/care-fund?notice=removed");
}
