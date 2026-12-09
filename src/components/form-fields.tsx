import type { ComponentProps, ReactNode } from "react";
import { humanTimeZone, reminderLabel } from "@/lib/schedule";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function InputField({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: ReactNode }) {
  return <Field label={label} hint={hint}><input {...props} /></Field>;
}

export function TextField({ label, hint, ...props }: ComponentProps<"textarea"> & { label: string; hint?: ReactNode }) {
  return <Field label={label} hint={hint}><textarea rows={3} {...props} /></Field>;
}

export function TimeZoneField({ zone, listId = "time-zones", hint }: { zone: string; listId?: string; hint?: string }) {
  const zones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
  return <Field label="Time zone" hint={hint}>
    <input name="time_zone" list={listId} defaultValue={zone} maxLength={80} autoComplete="off" required />
    <datalist id={listId}>{zones.map((item) => <option key={item} value={item}>{humanTimeZone(item)}</option>)}</datalist>
  </Field>;
}

export function ReminderField({ value, short = false }: { value: number | null; short?: boolean }) {
  const options = short ? [0, 5, 10, 15, 30, 60, 120, 180] : [0, 15, 30, 60, 120, 720, 1440, 2880, 10080];
  if (value !== null && !options.includes(value)) options.push(value);
  return <Field label="Remind me">
    <select name="reminder_minutes" defaultValue={value ?? ""}>
      <option value="">Off</option>
      {options.sort((a, b) => a - b).map((minutes) => <option key={minutes} value={minutes}>{reminderLabel(minutes)}</option>)}
    </select>
  </Field>;
}
