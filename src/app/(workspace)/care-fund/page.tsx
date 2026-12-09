import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { CareFund } from "@/components/care-fund";
import { InputField } from "@/components/form-fields";
import { PrivyCareFund } from "@/components/privy-wallet";
import { PageHeading, Pagination, Success, pageNumber, pageSize, pagerRange, type QueryPage } from "@/components/ui";
import { deleteGoal, saveGoal } from "@/lib/actions/goals";
import { requireSession } from "@/lib/session";
import { privyAppId } from "@/lib/privy/config";
import { id } from "@/lib/validation";
import { walletBrowseLinks } from "@/lib/wallet-links";

export const metadata: Metadata = { title: "Care Fund" };

export default async function CareFundPage({ searchParams }: QueryPage) {
  const { supabase, user } = await requireSession("/care-fund");
  const query = await searchParams;
  const page = pageNumber(query.page);
  const entry = id.safeParse(query.edit);
  const [goals, editing, account] = await Promise.all([
    supabase.from("savings_goals").select("*").order("created_at", { ascending: false }).order("id").range(...pagerRange(page)),
    entry.success ? supabase.from("savings_goals").select("*").eq("id", entry.data).maybeSingle() : null,
    privyAppId() ? supabase.from("privy_accounts").select("privy_user_id").eq("user_id", user.id).maybeSingle() : null,
  ]);
  if (goals.error || editing?.error) throw new Error("Unable to load savings goals.");
  if (editing && !editing.data) notFound();
  const goal = editing?.data;
  const editor = query.new === "1" || goal;
  const fund = { goals: goals.data.slice(0, pageSize), browseLinks: walletBrowseLinks(process.env.NEXT_PUBLIC_SITE_URL) };
  return <>
    <PageHeading title="Care Fund" description="Set aside a target for future healthcare and see how much your wallet could cover."
      action={<Link href="/care-fund?new=1" className="button primary"><Plus size={18} /> New savings goal</Link>} />
    <Success>{query.notice === "added" ? "Savings goal created." : query.notice === "saved" ? "Savings goal updated." :
      query.notice === "removed" ? "Savings goal deleted." : null}</Success>
    {editor && <section className="editor-panel mb-4" aria-label={goal ? "Edit savings goal" : "New savings goal"}>
      <div className="panel-heading"><h2>{goal ? "Edit savings goal" : "New savings goal"}</h2>
        <Link className="text-link" href="/care-fund">Close editor</Link></div>
      <ActionForm className="stack-form" action={saveGoal} submit={goal ? "Save goal" : "Create goal"}>
        {goal && <input type="hidden" name="id" value={goal.id} />}
        <InputField name="name" label="Goal name" required maxLength={100} defaultValue={goal?.name} placeholder="e.g. Annual dental care" />
        <div className="form-grid">
          <InputField name="target_usd" label="Target amount (USD)" type="number" min="0.01" max="9999999999.99" step="0.01"
            required defaultValue={goal?.target_usd} />
          <InputField name="target_date" label="Target date (optional)" type="date" min="1900-01-01" max="2200-12-31" defaultValue={goal?.target_date ?? ""} />
        </div>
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
