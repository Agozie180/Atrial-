"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, invalid } from "@/lib/action-state";
import { appointmentSchema, fields, id, medicationSchema, recordSchema, testSchema } from "@/lib/validation";
import { canonicalTimeZone, instantFromLocal } from "@/lib/schedule";
import { workspace, WorkspaceUnavailableError } from "@/lib/session";

const writeError = { error: "We couldn’t save this change. Check your access and try again." };
const profileError = { error: "Switch to the profile for this form and try again." };

type ScheduleFields = { date: string; time: string; time_zone: string };
type OriginalSchedule = (ScheduleFields & { id: string }) | null;

function changedInstant(input: ScheduleFields, entry: string | null, original: OriginalSchedule) {
  // Leaving the scheduling fields out of a notes-only update preserves the exact instant,
  // including the first occurrence of a repeated local hour and any saved seconds.
  if (original && original.id === entry && input.date === original.date && input.time === original.time &&
      input.time_zone === canonicalTimeZone(original.time_zone)) return null;
  return instantFromLocal(input.date + "T" + input.time, input.time_zone);
}

async function editContext(form: FormData) {
  try {
    const context = await workspace();
    return context.canManage && context.active.id === form.get("profile_id") ? context : profileError;
  } catch (error) {
    if (!(error instanceof WorkspaceUnavailableError)) throw error;
    return { error: "Atrial couldn’t reach your care workspace. Try again shortly." };
  }
}

function entryId(form: FormData) {
  return z.union([id, z.literal(null)]).safeParse(form.get("id"));
}

function saved(path: string, state = "saved", history = false): never {
  revalidatePath("/", "layout");
  redirect(path + "?notice=" + state + (history ? "&view=history" : ""));
}

export async function saveMedication(_: ActionState, form: FormData): Promise<ActionState> {
  const input = medicationSchema.safeParse({
    ...fields(form, ["name", "dosage", "instructions", "frequency", "interval_days", "start_date", "end_date", "time_zone", "reminder_minutes", "refill_date"]),
    interval_days: form.get("interval_days") || "1",
    weekdays: form.getAll("weekdays"),
    dose_times: form.getAll("dose_times"),
  });
  if (!input.success) return invalid(input.error);
  const entry = entryId(form);
  if (!entry.success) return writeError;
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const table = ctx.supabase.from("medications");
  const query = entry.data
    ? table.update(input.data).eq("id", entry.data).eq("care_profile_id", ctx.active.id).is("archived_at", null)
    : table.insert({ ...input.data, care_profile_id: ctx.active.id });
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved("/medications", entry.data ? "saved" : "added");
}

export async function archiveMedication(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await editContext(form);
  const entry = id.safeParse(form.get("id"));
  if ("error" in ctx) return ctx;
  if (!entry.success) return profileError;
  const result = await ctx.supabase.from("medications").update({ archived_at: new Date().toISOString() })
    .eq("id", entry.data).eq("care_profile_id", ctx.active.id).is("archived_at", null).select("id").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved("/medications", "archived");
}

export async function recordDose(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const input = z.object({ dose_id: id, outcome: z.enum(["taken", "skipped"]) }).safeParse(fields(form, ["dose_id", "outcome"]));
  if (!input.success) return invalid(input.error);
  const { error } = await ctx.supabase.rpc("record_dose", input.data);
  if (error?.code === "22023") return { error: "Undo the previous dose log before correcting it." };
  if (error) return { error: "This dose is unavailable. Refresh the schedule and try again." };
  revalidatePath("/", "layout");
  return { message: input.data.outcome === "taken" ? "Dose marked taken." : "Dose marked skipped." };
}

export async function undoDose(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const input = z.object({ dose_id: id, expected_status: z.enum(["taken", "skipped"]),
    expected_acted_at: z.iso.datetime({ offset: true }) })
    .safeParse(fields(form, ["dose_id", "expected_status", "expected_acted_at"]));
  if (!input.success) return invalid(input.error);
  const { error } = await ctx.supabase.rpc("undo_dose", input.data);
  if (error) return { error: "This dose log has changed or is unavailable. Refresh and try again." };
  revalidatePath("/", "layout");
  return { message: "Dose log undone." };
}

export async function saveAppointment(original: OriginalSchedule, _: ActionState, form: FormData): Promise<ActionState> {
  const input = appointmentSchema.safeParse(fields(form, ["purpose", "hospital", "doctor", "address", "notes", "date",
    "time", "time_zone", "reminder_minutes", "follow_up_to"]));
  if (!input.success) return invalid(input.error);
  const entry = entryId(form);
  if (!entry.success) return writeError;
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const { time_zone, follow_up_to, purpose, hospital, doctor, address, notes, reminder_minutes } = input.data;
  const scheduled_at = changedInstant(input.data, entry.data, original);
  const data = { purpose, hospital, doctor, address, notes, reminder_minutes, ...(scheduled_at && { time_zone, scheduled_at }) };
  const table = ctx.supabase.from("appointments");
  const query = entry.data
    ? table.update(data).eq("care_profile_id", ctx.active.id).eq("id", entry.data)
    : table.insert({ ...data, follow_up_to, care_profile_id: ctx.active.id });
  const result = await query.select("id, status, scheduled_at").maybeSingle();
  if (result.error?.code === "23514" && [
    "That appointment is unavailable for follow-up.",
    "Schedule the follow-up after the original appointment.",
    "Schedule the original appointment before its follow-up visits.",
  ].includes(result.error.message)) return { error: result.error.message };
  if (result.error?.code === "23503" && follow_up_to) return { error: "That appointment is unavailable for follow-up." };
  if (result.error || !result.data) return writeError;
  saved("/appointments", entry.data ? "saved" : "added",
    result.data.status !== "scheduled" || Date.parse(result.data.scheduled_at) < Date.now());
}

export async function saveTest(original: OriginalSchedule, _: ActionState, form: FormData): Promise<ActionState> {
  const input = testSchema.safeParse(fields(form, ["name", "laboratory", "notes", "result_notes", "date",
    "time", "time_zone", "reminder_minutes"]));
  if (!input.success) return invalid(input.error);
  const entry = entryId(form);
  if (!entry.success) return writeError;
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const { time_zone, name, laboratory, notes, reminder_minutes, result_notes } = input.data;
  const scheduled_at = changedInstant(input.data, entry.data, original);
  const data = { name, laboratory, notes, reminder_minutes, ...(scheduled_at && { time_zone, scheduled_at }) };
  const table = ctx.supabase.from("medical_tests");
  const query = entry.data
    ? table.update({ ...data, result_notes }).eq("care_profile_id", ctx.active.id).eq("id", entry.data)
    : table.insert({ ...data, care_profile_id: ctx.active.id });
  const result = await query.select("id, status, scheduled_at").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved("/tests", entry.data ? "saved" : "added",
    result.data.status !== "scheduled" || Date.parse(result.data.scheduled_at) < Date.now());
}

export async function setVisitStatus(_: ActionState, form: FormData): Promise<ActionState> {
  const input = z.object({ id, kind: z.enum(["appointment", "test"]), status: z.enum(["scheduled", "completed", "cancelled"]) })
    .safeParse(fields(form, ["id", "kind", "status"]));
  if (!input.success) return invalid(input.error);
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const { kind, status } = input.data;
  const table = ctx.supabase.from(kind === "appointment" ? "appointments" : "medical_tests");
  const result = await table.update({ status }).eq("id", input.data.id).eq("care_profile_id", ctx.active.id)
    .select("id, scheduled_at").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved(kind === "appointment" ? "/appointments" : "/tests", status === "scheduled" ? "restored" : status,
    status !== "scheduled" || Date.parse(result.data.scheduled_at) < Date.now());
}

export async function saveRecord(original: OriginalSchedule, _: ActionState, form: FormData): Promise<ActionState> {
  const input = recordSchema.safeParse(fields(form, ["title", "notes", "category", "date", "time", "time_zone"]));
  if (!input.success) return invalid(input.error);
  const entry = entryId(form);
  if (!entry.success) return writeError;
  const ctx = await editContext(form);
  if ("error" in ctx) return ctx;
  const { time_zone, title, notes, category } = input.data;
  const happened_at = changedInstant(input.data, entry.data, original);
  const data = { title, notes, category, ...(happened_at && { time_zone, happened_at }) };
  const table = ctx.supabase.from("health_records");
  const query = entry.data
    ? table.update(data).eq("care_profile_id", ctx.active.id).eq("id", entry.data)
    : table.insert({ ...data, care_profile_id: ctx.active.id });
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved("/timeline", entry.data ? "saved" : "added");
}

export async function deleteRecord(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await editContext(form);
  const entry = id.safeParse(form.get("id"));
  if ("error" in ctx) return ctx;
  if (!entry.success) return profileError;
  const result = await ctx.supabase.from("health_records").delete().eq("id", entry.data)
    .eq("care_profile_id", ctx.active.id).select("id").maybeSingle();
  if (result.error || !result.data) return writeError;
  saved("/timeline", "removed");
}
