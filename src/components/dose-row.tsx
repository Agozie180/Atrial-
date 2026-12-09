import { Pill } from "lucide-react";
import type { Dose } from "@/lib/database.types";
import { recordDose } from "@/lib/actions/health";
import { formatClock, formatWhen, localFields } from "@/lib/schedule";
import { ActionForm } from "./action-form";
import { IconTile, Status } from "./ui";

export function DoseRow({ dose, profile, manage, displayZone, heading: Heading = "h3" }: {
  dose: Dose;
  profile: string;
  manage: boolean;
  displayZone?: string;
  heading?: "h2" | "h3" | "h4";
}) {
  const canRecord = manage && dose.local_date <= localFields(dose.time_zone).date;
  const time = displayZone ? formatClock(localFields(displayZone, dose.scheduled_at).time) : formatWhen(dose.scheduled_at, dose.time_zone);
  return <li className="dose-row">
    <IconTile icon={Pill} />
    <div className="row-copy">
      <Heading>{dose.name}</Heading>
      <p className="muted wrap-content">{dose.dosage} · <time dateTime={dose.scheduled_at}>{time}</time></p>
      {dose.instructions && <p className="muted wrap-content">{dose.instructions}</p>}
    </div>
    <div className="row-meta">
      <Status status={dose.status} />
      {canRecord && <ActionForm action={recordDose}>
        <input name="profile_id" type="hidden" value={profile} />
        <input name="dose_id" type="hidden" value={dose.id} />
        {dose.status !== "taken" && <button className="button secondary small-button" type="submit" name="outcome" value="taken"
          aria-label={"Mark " + dose.name + " taken"}>Taken</button>}
        {dose.status !== "skipped" && <button className="button secondary small-button" type="submit" name="outcome" value="skipped"
          aria-label={"Skip " + dose.name + " dose"}>Skip</button>}
      </ActionForm>}
    </div>
  </li>;
}
