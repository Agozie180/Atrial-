"use client";

import { useId, useState } from "react";
import { canonicalTimeZone } from "@/lib/schedule";
import { matchingTimeZones, type TimeZoneOption } from "@/lib/time-zones";

export function TimeZonePicker({ initialValue, options, hint, device }: {
  initialValue: string;
  options: TimeZoneOption[];
  hint?: string;
  device?: boolean;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(initialValue);
  const [status, setStatus] = useState("");
  const matches = matchingTimeZones(options, query);
  const visibleValue = matches.some(({ value }) => value === selected) ? selected : "";

  function choose(value: string) {
    setSelected(value);
    setQuery("");
    setStatus("");
  }

  function useDeviceZone() {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const canonical = detected ? canonicalTimeZone(detected) : null;
    const match = options.find((option) => option.value === canonical || option.names.includes(detected));
    if (!match) {
      setStatus("We couldn’t match this device’s time zone. Choose a city or country below.");
      return;
    }
    choose(match.value);
    setStatus(`Selected ${match.label}. Save the profile to apply it.`);
  }

  return <div className="time-zone-picker">
    <label className="field" htmlFor={`${id}-search`}><span>Find a time zone</span>
      <input id={`${id}-search`} type="search" autoComplete="off" placeholder="City, country or time zone" maxLength={80} value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); setStatus(""); }} />
    </label>
    <label className="field" htmlFor={`${id}-selection`}><span>Time zone</span>
      <select id={`${id}-selection`} name="time_zone" required value={visibleValue}
        aria-describedby={hint ? `${id}-hint` : undefined} onChange={(event) => choose(event.currentTarget.value)}>
        <option value="" disabled>{matches.length ? "Choose a time zone" : "No matching time zones"}</option>
        {matches.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    {device && <button className="text-button small" type="button" onClick={useDeviceZone}>Use device time zone</button>}
    {hint && <p id={`${id}-hint`} className="small muted">{hint}</p>}
    {status && <p className="small muted" role="status">{status}</p>}
    {matches.length === 0 && <p className="small muted" role="status">Try your country or a nearby city in the same time zone.</p>}
  </div>;
}
