import { describe, expect, it } from "vitest";
import { canonicalTimeZone, dayBounds, instantFromLocal, localFields } from "../../src/lib/schedule";
import { medicationSchema } from "../../src/lib/validation";
import regionData from "../../src/lib/time-zone-regions.json";
import { matchingTimeZones, timeZoneChoices } from "../../src/lib/time-zones";

const medication = {
  name: "Daily dose", dosage: "One tablet", instructions: "", frequency: "daily", interval_days: "1",
  weekdays: [], start_date: "2026-04-01", end_date: "", dose_times: ["19:00", "08:00"], time_zone: "Africa/Lagos",
  reminder_minutes: "0", refill_date: "",
};

describe("healthcare schedules", () => {
  it("finds the local date and day boundaries independently of the server timezone", () => {
    expect(dayBounds("Africa/Lagos", "2026-04-01T23:30:00Z")).toEqual({
      date: "2026-04-02", start: "2026-04-01T23:00:00Z", end: "2026-04-02T23:00:00Z",
    });
  });

  it("matches PostgreSQL's policy for skipped and repeated times in a DST transition", () => {
    expect(instantFromLocal("2026-03-08T02:30", "America/New_York")).toBe("2026-03-08T07:30:00Z");
    expect(instantFromLocal("2026-11-01T01:30", "America/New_York")).toBe("2026-11-01T06:30:00Z");
    expect(localFields("America/New_York", "2026-03-08T07:30:00Z").time).toBe("03:30");
    expect(dayBounds("America/New_York", "2026-03-08T12:00:00Z").end).toBe("2026-03-09T04:00:00Z");
  });

  it("uses local calendar days when the upcoming schedule crosses a clock change", () => {
    expect(dayBounds("America/New_York", "2026-03-07T22:00:00Z", 1)).toEqual({
      date: "2026-03-08", start: "2026-03-08T05:00:00Z", end: "2026-03-09T04:00:00Z",
    });
  });

  it("validates zones and preserves reminders enabled at the time of the dose", () => {
    expect(medicationSchema.parse({ ...medication, time_zone: "africa/lagos" }).time_zone).toBe("Africa/Lagos");
    expect(medicationSchema.safeParse({ ...medication, time_zone: "Mars/Station" }).success).toBe(false);
    expect(medicationSchema.parse(medication)).toMatchObject({ dose_times: ["08:00", "19:00"], reminder_minutes: 0 });
    expect(medicationSchema.parse({ ...medication, reminder_minutes: "" }).reminder_minutes).toBeNull();
  });

  it("handles a 45-minute timezone offset, the international date line, and a 30-minute DST gap", () => {
    expect(instantFromLocal("2026-04-02T08:00", "Asia/Kathmandu")).toBe("2026-04-02T02:15:00Z");
    expect(dayBounds("Pacific/Kiritimati", "2026-04-01T11:00:00Z")).toEqual({
      date: "2026-04-02", start: "2026-04-01T10:00:00Z", end: "2026-04-02T10:00:00Z",
    });
    expect(instantFromLocal("2026-10-04T02:15", "Australia/Lord_Howe")).toBe("2026-10-03T15:45:00Z");
  });

  it("rejects duplicate doses, inverted dates, and weekdays missing a selection", () => {
    expect(medicationSchema.safeParse({ ...medication, dose_times: ["08:00", "08:00"] }).success).toBe(false);
    expect(medicationSchema.safeParse({ ...medication, end_date: "2026-03-31" }).success).toBe(false);
    expect(medicationSchema.safeParse({ ...medication, frequency: "weekdays" }).success).toBe(false);
    expect(medicationSchema.parse({ ...medication, frequency: "weekdays", weekdays: ["5", "1"] }).weekdays).toEqual([1, 5]);
  });
});

describe("international time zone choices", () => {
  const { options } = timeZoneChoices("UTC");

  it("offers every IANA country-table entry supported by the scheduling engine", () => {
    const names = new Set(options.flatMap((option) => option.names));
    const missing = Object.values(regionData.regions).flat().filter((zone) => !names.has(zone));
    expect(Object.keys(regionData.regions)).toHaveLength(247);
    expect(missing).toEqual([]);
    expect(options.every(({ value }) => canonicalTimeZone(value) === value)).toBe(true);
  });

  it("finds Ebonyi, city names, IANA aliases, diacritics and countries with multiple zones", () => {
    for (const query of ["  EbonYi ", "Nigeria", "Abakaliki", "Africa/Lagos"]) {
      expect(matchingTimeZones(options, query).map(({ value }) => value)).toEqual(["Africa/Lagos"]);
    }
    expect(matchingTimeZones(options, "London").map(({ value }) => value)).toContain("Europe/London");
    expect(matchingTimeZones(options, "Asia/Kolkata").map(({ value }) => value)).toEqual([canonicalTimeZone("Asia/Kolkata")]);
    expect(matchingTimeZones(options, "Kiribati").map(({ value }) => value)).toEqual(expect.arrayContaining([
      "Pacific/Tarawa", canonicalTimeZone("Pacific/Kanton"), "Pacific/Kiritimati",
    ]));
    expect(matchingTimeZones(options, "Sao Paulo").map(({ value }) => value)).toContain("America/Sao_Paulo");
    expect(matchingTimeZones(options, "Mars/Station")).toEqual([]);
  });

  it("retains saved aliases and fixed offsets", () => {
    expect(timeZoneChoices("Asia/Calcutta").current.label).toBe("India · Kolkata");
    expect(timeZoneChoices("Etc/GMT+7").current.value).toBe("Etc/GMT+7");
  });
});
