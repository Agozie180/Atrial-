import "server-only";
import type { workspace } from "./session";

type Workspace = Awaited<ReturnType<typeof workspace>>;

export function dosesFor({ supabase, active }: Workspace) {
  return supabase.from("medication_doses").select("*, medications!inner(care_profile_id)")
    .eq("medications.care_profile_id", active.id);
}
