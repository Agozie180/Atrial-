import { Temporal } from "@js-temporal/polyfill";

export function canonicalTimeZone(value: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function instantFromLocal(value: string, timeZone: string) {
  // PostgreSQL also uses the later instant for DST gaps and repeated wall times.
  return Temporal.PlainDateTime.from(value)
    .toZonedDateTime(timeZone, { disambiguation: "later" }).toInstant().toString();
}

export function localFields(timeZone: string, value?: string) {
  const instant = value ? Temporal.Instant.from(value) : Temporal.Now.instant();
  const local = instant.toZonedDateTimeISO(timeZone);
  return { date: local.toPlainDate().toString(), time: local.toPlainTime().toString({ smallestUnit: "minute" }) };
}

export function dayBounds(timeZone: string, now?: string, daysAhead = 0) {
  const date = Temporal.PlainDate.from(localFields(timeZone, now).date).add({ days: daysAhead });
  return {
    date: date.toString(),
    start: date.toZonedDateTime(timeZone).toInstant().toString(),
    end: date.add({ days: 1 }).toZonedDateTime(timeZone).toInstant().toString(),
  };
}

export function formatDay(date: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) {
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"));
}

export function formatWhen(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
}

export function formatClock(time: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "numeric" })
    .format(new Date("2000-01-01T" + time.slice(0, 5) + ":00Z"));
}

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function humanTimeZone(zone: string) {
  return zone.replaceAll("_", " ");
}

export function reminderLabel(minutes: number | null) {
  if (minutes === null) return "Off";
  if (minutes === 0) return "At the scheduled time";
  if (minutes % 1440 === 0) return (minutes / 1440) + (minutes === 1440 ? " day before" : " days before");
  if (minutes % 60 === 0) return (minutes / 60) + (minutes === 60 ? " hour before" : " hours before");
  return minutes + " minutes before";
}
