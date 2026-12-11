import { z } from "zod";
import { canonicalTimeZone } from "./schedule";

export const id = z.uuid();
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const timeZone = z.string().trim().transform((value, context) => {
  const zone = canonicalTimeZone(value);
  if (zone) return zone;
  context.addIssue({ code: "custom", message: "Choose a time zone from the list." });
  return z.NEVER;
});
const required = (max: number, name: string) => z.string().trim().min(1, name + " is required.").max(max);
const optional = (max: number) => z.string().trim().max(max).transform((value) => value || null);
const date = z.iso.date().refine((value) => value >= "1900-01-01" && value <= "2200-12-31", "Enter a date between 1900 and 2200.");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time.");
const nullableDate = z.union([date, z.literal("").transform(() => null)]);
const reminder = (max: number) => z.union([
  z.literal("").transform(() => null),
  z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().int().min(0).max(max)),
]);

export const defaultPersonalProfileName = "My health";

export const profileSchema = z.object({
  name: required(80, "Name"),
  relationship: optional(60),
  time_zone: timeZone,
});

export const medicationSchema = z.object({
  name: required(100, "Medication name"),
  dosage: required(100, "Dosage"),
  instructions: optional(1000),
  frequency: z.enum(["daily", "weekdays", "interval"]),
  interval_days: z.coerce.number().int().min(1).max(365),
  weekdays: z.array(z.coerce.number().int().min(1).max(7)).max(7),
  start_date: date,
  end_date: nullableDate,
  dose_times: z.array(clock).min(1, "Add at least one dose time.").max(12),
  time_zone: timeZone,
  reminder_minutes: reminder(180),
  refill_date: nullableDate,
}).superRefine((value, ctx) => {
  if (value.end_date && value.end_date < value.start_date) {
    ctx.addIssue({ code: "custom", path: ["end_date"], message: "The end date must be on or after the start date." });
  }
  if (value.frequency === "weekdays" && value.weekdays.length === 0) {
    ctx.addIssue({ code: "custom", path: ["weekdays"], message: "Select at least one weekday." });
  }
  if (new Set(value.dose_times).size !== value.dose_times.length) {
    ctx.addIssue({ code: "custom", path: ["dose_times"], message: "Use a different time for each dose." });
  }
}).transform((value) => ({
  ...value,
  interval_days: value.frequency === "interval" ? value.interval_days : 1,
  weekdays: value.frequency === "weekdays" ? [...new Set(value.weekdays)].sort() : [],
  dose_times: [...value.dose_times].sort(),
}));

const schedulingFields = {
  date,
  time: clock,
  time_zone: timeZone,
  reminder_minutes: reminder(10080),
  notes: optional(2000),
};

export const appointmentSchema = z.object({
  ...schedulingFields,
  purpose: required(120, "Purpose"),
  hospital: required(120, "Hospital or clinic"),
  doctor: optional(120),
  address: optional(240),
  follow_up_to: z.union([id, z.literal("").transform(() => null)]),
});

export const testSchema = z.object({
  ...schedulingFields,
  name: required(120, "Test name"),
  laboratory: required(120, "Laboratory"),
  result_notes: optional(2000),
});

export const recordSchema = z.object({
  title: required(120, "Title"),
  notes: required(4000, "Details"),
  category: z.enum(["note", "symptom", "diagnosis", "procedure", "other"]),
  date, time: clock, time_zone: timeZone,
});

const usdAmount = z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter an amount in USD with up to two decimal places.").transform(Number);

export const goalSchema = z.object({
  name: required(100, "Goal name"),
  target_usd: usdAmount.pipe(z.number().gt(0, "Enter a target above zero.")),
  saved_usd: z.union([usdAmount, z.literal("").transform(() => 0)]).optional(),
  target_date: nullableDate,
});

export const goalSourceSchema = z.object({ kind: z.enum(["appointment", "test"]), source: id });

export function fields(formData: FormData, names: readonly string[]) {
  return Object.fromEntries(names.map((name) => [name, formData.get(name) ?? ""]));
}
