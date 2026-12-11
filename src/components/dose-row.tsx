import { Pill } from "lucide-react";
import type { Dose } from "@/lib/database.types";
import { recordDose, undoDose } from "@/lib/actions/health";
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
  const settled = dose.status === "taken" || dose.status === "skipped";
  const canAct = manage && dose.local_date <= localFields(dose.time_zone).date &&
    (settled ? dose.acted_at !== null : !dose.superseded);
  const time = displayZone ? formatClock(localFields(displayZone, dose.scheduled_at).time) : formatWhen(dose.scheduled_at, dose.time_zone);
  return <li className="dose-row">
    <IconTile icon={Pill} green />
    <div className="row-copy">
      <Heading>{dose.name}</Heading>
      <p className="muted wrap-content">{dose.dosage} · <time dateTime={dose.scheduled_at}>{time}</time></p>
      {dose.instructions && <p className="muted wrap-content">{dose.instructions}</p>}
    </div>
    <div className="row-meta">
      <Status status={dose.status} />
      {canAct && <ActionForm action={settled ? undoDose : recordDose}
        pendingLabel={settled ? "Undoing dose log…" : "Saving dose…"}>
        <input name="profile_id" type="hidden" value={profile} />
        <input name="dose_id" type="hidden" value={dose.id} />
        {settled ? <>
          <input name="expected_status" type="hidden" value={dose.status} />
          <input name="expected_acted_at" type="hidden" value={dose.acted_at ?? ""} />
          <button className="button secondary small-button" type="submit" aria-label={"Undo " + dose.name + " dose log"}>Undo log</button>
        </> : <>
          <button className="button secondary small-button" type="submit" name="outcome" value="taken"
            aria-label={"Mark " + dose.name + " taken"}>Taken</button>
          <button className="button secondary small-button" type="submit" name="outcome" value="skipped"
            aria-label={"Skip " + dose.name + " dose"}>Skip</button>
        </>}
      </ActionForm>}
    </div>
  </li>;
}
