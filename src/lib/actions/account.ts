"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { clearSessionCookies, createServiceClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/action-state";

export async function deleteAccount(_: ActionState, form: FormData): Promise<ActionState> {
  const { user } = await requireSession("/settings");
  if (form.get("confirmation") !== "DELETE" || form.get("wallet_acknowledgement") !== "on") {
    return { error: "Confirm wallet access and type DELETE to remove your Atrial account." };
  }
  const admin = createServiceClient();
  if (!admin || (await admin.auth.admin.deleteUser(user.id, false).catch(() => ({ error: true }))).error) {
    return { error: "Atrial couldn’t complete the deletion. Refresh Settings to check whether your account is still active." };
  }
  await clearSessionCookies();
  redirect("/privacy?account=deleted");
}
