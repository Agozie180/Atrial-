import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { CareFund } from "@/components/care-fund";
import { SavingsPreview } from "@/components/savings-preview";
import { InputField } from "@/components/form-fields";
import { PrivyCareFund } from "@/components/privy-wallet";
import { PageHeading, Pagination, Success, pageNumber, pageSize, pagerRange, type QueryPage } from "@/components/ui";
import { deleteGoal, saveGoal } from "@/lib/actions/goals";
import { privyAppId } from "@/lib/privy/config";
import { formatWhen, localFields } from "@/lib/schedule";
import { linkedPrivyAccount, workspace } from "@/lib/session";
import { goalSourceSchema, id } from "@/lib/validation";

export const metadata: Metadata = { title: "Care Fund" };
const goalColumns = "id,name,target_usd,saved_usd,target_date,appointment:appointments(purpose,scheduled_at,time_zone),test:medical_tests(name,scheduled_at,time_zone)";

export default async function CareFundPage({ searchParams }: QueryPage) {
  const { supabase, user, profiles } = await workspace();
  const query = await searchParams;
  const page = pageNumber(query.page);
  const entry = id.safeParse(query.edit);
  const requested = !entry.success && query.new === "1" && (query.source !== undefined || query.kind !== undefined);
  const source = requested ? goalSourceSchema.safeParse({ kind: query.kind, source: query.source }) : null;
  if (source && !source.success) notFound();
  const plan = source?.data;
  const ownedProfiles = profiles.filter((profile) => profile.owner_id === user.id).map((profile) => profile.id);
  const relatedCare = plan && (plan.kind === "appointment"
    ? supabase.from("appointments").select("purpose,scheduled_at,time_zone").eq("id", plan.source).in("care_profile_id", ownedProfiles).maybeSingle()
    : supabase.from("medical_tests").select("name,scheduled_at,time_zone").eq("id", plan.source).in("care_profile_id", ownedProfiles).maybeSingle());

  const [goals, editing, account, care, existing] = await Promise.all([
    supabase.from("savings_goals").select(goalColumns).order("created_at", { ascending: false }).order("id").range(...pagerRange(page)),
    entry.success ? supabase.from("savings_goals").select(goalColumns).eq("id", entry.data).maybeSingle() : null,
    privyAppId() ? linkedPrivyAccount() : null,
    relatedCare,
    plan ? supabase.from("savings_goals").select("id").eq(plan.kind === "appointment" ? "appointment_id" : "medical_test_id", plan.source).maybeSingle() : null,
  ]);
  if (goals.error || editing?.error || care?.error || existing?.error) throw new Error("Unable to load savings goals.");
  if (editing && !editing.data) notFound();
  if (plan && !care?.data) notFound();
  if (existing?.data) redirect("/care-fund?edit=" + existing.data.id);
  const goal = editing?.data;
  const editor = query.new === "1" || goal;
  const linkedCare = goal?.appointment ?? goal?.test ?? care?.data;
  const careName = linkedCare ? ("purpose" in linkedCare ? linkedCare.purpose : linkedCare.name) : undefined;
  const dueDate = care?.data && localFields(care.data.time_zone, care.data.scheduled_at).date;
  const editorTitle = goal ? "Edit savings goal" : plan ? "Plan care expense" : "New savings goal";
  const fund = { goals: goals.data.slice(0, pageSize) };
  return <>
    <PageHeading title="Care Fund" description="Plan upcoming healthcare costs and track what you’ve saved."
      action={<Link href="/care-fund?new=1" className="button primary"><Plus size={18} /> New savings goal</Link>} />
    <Success>{query.notice === "added" ? "Savings goal created." : query.notice === "saved" ? "Savings goal updated." :
      query.notice === "removed" ? "Savings goal deleted." : null}</Success>
    {editor && <section className="editor-panel mb-4" aria-label={editorTitle}>
      <div className="panel-heading">
        <div><h2>{editorTitle}</h2>
          {linkedCare && <p>{careName} · <time dateTime={linkedCare.scheduled_at}>{formatWhen(linkedCare.scheduled_at, linkedCare.time_zone)}</time></p>}
        </div>
        <Link className="text-link" href="/care-fund">Close editor</Link>
      </div>
      <ActionForm className="stack-form" action={saveGoal} submit={goal ? "Save goal" : "Create goal"}>
        {goal && <input type="hidden" name="id" value={goal.id} />}
        {plan && <><input type="hidden" name="kind" value={plan.kind} /><input type="hidden" name="source" value={plan.source} /></>}
        <InputField name="name" label="Goal name" required maxLength={100} defaultValue={goal?.name ?? careName?.slice(0, 100)} placeholder="e.g. Annual dental care" />
        <SavingsPreview key={goal?.id ?? "new"} target={goal?.target_usd} saved={goal?.saved_usd}>
          <div className="form-grid">
            <InputField name="target_usd" label="Target amount (USD)" type="number" min="0.01" max="9999999999.99" step="0.01"
              hint="What you expect to pay out of pocket."
              required defaultValue={goal?.target_usd} />
            <InputField name="saved_usd" label="Amount saved (USD)" type="number" min="0" max="9999999999.99" step="0.01"
              hint="Money already set aside for this expense."
              defaultValue={goal?.saved_usd ?? 0} />
            <InputField name="target_date" label="Target date (optional)" type="date" min="1900-01-01" max="2200-12-31" defaultValue={goal?.target_date ?? dueDate ?? ""} />
          </div>
        </SavingsPreview>
      </ActionForm>
      {goal && <div className="editor-footer"><ActionForm action={deleteGoal} confirm="Delete this savings goal?">
        <input type="hidden" name="id" value={goal.id} />
        <button className="button danger small-button" type="submit"><Trash2 size={15} />Delete goal</button>
      </ActionForm></div>}
    </section>}
    {account?.data ? <PrivyCareFund {...fund} linkedId={account.data.privy_user_id} /> : <CareFund {...fund} />}
    <Pagination page={page} more={goals.data.length > pageSize} href={(n) => "/care-fund?page=" + n} />
  </>;
}
