import { timeZoneChoices } from "@/lib/time-zones";
import { TimeZonePicker } from "./time-zone-picker";

export function TimeZoneField({ zone, hint, device }: { zone: string; hint?: string; device?: boolean }) {
  const { current, options } = timeZoneChoices(zone);
  return <TimeZonePicker key={current.value} initialValue={current.value} options={options} hint={hint} device={device} />;
}
