import regionData from "./time-zone-regions.json";
import { canonicalTimeZone, humanTimeZone } from "./schedule";

export type TimeZoneOption = { value: string; label: string; names: string[]; search: string };

const commonSearchTerms: Record<string, string> = {
  GB: "UK Britain",
  NG: "Ebonyi Abakaliki West Africa Time WAT",
  US: "USA",
};

export function normalizeTimeZoneSearch(value: string) {
  return value.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().replace(/[\s_.\-/·]+/g, " ").trim();
}

let options: TimeZoneOption[] | undefined;

function timeZones() {
  if (options) return options;
  const regions = new Intl.DisplayNames(["en"], { type: "region" });
  const zones = new Map<string, TimeZoneOption>();

  function add(name: string, label: string, keywords: string) {
    const value = canonicalTimeZone(name);
    if (!value) return;
    const existing = zones.get(value);
    if (existing) {
      if (!existing.names.includes(name)) existing.names.push(name);
      existing.search += " " + normalizeTimeZoneSearch(keywords + " " + name);
      return;
    }
    zones.set(value, { value, label, names: [...new Set([value, name])],
      search: normalizeTimeZoneSearch([label, keywords, name, value].join(" ")) });
  }

  add("UTC", "UTC", "Coordinated Universal Time Etc/UTC GMT");
  for (const [region, names] of Object.entries(regionData.regions)) {
    const country = regions.of(region) ?? region;
    for (const name of names) {
      const city = humanTimeZone(name.split("/").at(-1) ?? name);
      add(name, `${country} · ${city}`, `${country} ${region} ${commonSearchTerms[region] ?? ""}`);
    }
  }
  for (const name of Intl.supportedValuesOf("timeZone")) add(name, humanTimeZone(name), "");
  for (let offset = -12; offset <= 14; offset++) {
    if (offset === 0) continue;
    const sign = offset < 0 ? "−" : "+";
    const name = `Etc/GMT${offset < 0 ? "+" : "-"}${Math.abs(offset)}`;
    add(name, `UTC${sign}${String(Math.abs(offset)).padStart(2, "0")}:00 (fixed offset)`, "");
  }

  const alphabetical = Array.from(zones.values()).filter(({ value }) => value !== "UTC")
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
  options = [zones.get("UTC")!, ...alphabetical];
  return options;
}

export function timeZoneChoices(saved: string) {
  const value = canonicalTimeZone(saved) ?? saved;
  const choices = timeZones();
  const current = choices.find((choice) => choice.value === value);
  if (current) return { options: choices, current };
  // Some saved profiles use a valid IANA alias or fixed-offset zone absent from the country table.
  const legacy = { value, label: humanTimeZone(saved), names: [saved, value], search: normalizeTimeZoneSearch(saved) };
  return { options: [legacy, ...choices], current: legacy };
}

export function matchingTimeZones(options: TimeZoneOption[], query: string) {
  const search = normalizeTimeZoneSearch(query);
  if (!search) return options;
  const canonical = canonicalTimeZone(query.trim());
  const exact = options.find((option) => option.value === canonical);
  if (exact) return [exact];
  const terms = search.split(" ");
  return options.filter((option) => terms.every((term) => option.search.includes(term)));
}
