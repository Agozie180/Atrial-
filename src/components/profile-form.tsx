import type { CareProfile } from "@/lib/database.types";
import { saveProfile } from "@/lib/actions/family";
import { ActionForm } from "./action-form";
import { InputField } from "./form-fields";
import { TimeZoneField } from "./time-zone-field";

export function ProfileForm({ profile, zone }: { profile?: CareProfile; zone: string }) {
  return <ActionForm className="stack-form" action={saveProfile} submit={profile ? "Save profile" : "Add dependant"}>
    {profile && <input name="id" type="hidden" value={profile.id} />}
    <InputField name="name" label="Name" defaultValue={profile?.name} autoComplete="off" maxLength={80} required />
    {profile?.kind !== "self" && <InputField name="relationship" label="Relationship" maxLength={60} required
      defaultValue={profile?.relationship ?? ""} placeholder="e.g. Parent, child or partner" />}
    <TimeZoneField zone={profile?.time_zone ?? zone} device={profile?.kind === "self"}
      hint="New schedules for this profile use this time zone. To change a saved schedule’s time zone, edit that schedule." />
  </ActionForm>;
}
