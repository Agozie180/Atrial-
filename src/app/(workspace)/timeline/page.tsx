import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, InputField, TextField } from "@/components/form-fields";
import { TimeZoneField } from "@/components/time-zone-field";
import {
  ActivityRow, EditorHeading, EmptyState, PageHeading, Pagination, ReadOnlyNote, Success,
  pageNumber, pageSize, pagerRange, type QueryPage,
} from "@/components/ui";
import { deleteRecord, saveRecord } from "@/lib/actions/health";
import type { TimelineEvent } from "@/lib/database.types";
import { medicationHref, visitHref } from "@/lib/health-links";
import { localFields } from "@/lib/schedule";
import { refreshDoses, workspace } from "@/lib/session";
import { id } from "@/lib/validation";

export const metadata: Metadata = { title: "Health timeline" };
const filters = [
  { key: "all", label: "All activities" },
  { key: "medication", label: "Medication" },
  { key: "appointment", label: "Appointments" },
  { key: "test", label: "Medical tests" },
  { key: "record", label: "Health records" },
] as const;

function timelineAction(event: TimelineEvent, canManage: boolean) {
  if (event.kind === "record") return canManage && <Link className="text-link" href={"/timeline?edit=" + event.id}
    aria-label={"Edit " + event.title}><Pencil size={14} /> Edit</Link>;
  const href = event.kind === "medication" ? medicationHref("dose", event.id) : visitHref(event.kind, event.id);
  return <Link className="text-link" href={href} aria-label={"View details for " + event.title}>Details <ArrowRight size={14} /></Link>;
}

export default async function Timeline({ searchParams }: QueryPage) {
  const { active, supabase, canManage } = await workspace();
  const query = await searchParams;
  const editing = id.safeParse(query.edit);
  if (canManage && (query.new === "1" || editing.success)) {
    const existing = editing.success ? await supabase.from("health_records").select("*").eq("care_profile_id", active.id)
      .eq("id", editing.data).maybeSingle() : null;
    if (existing?.error) throw new Error("Unable to load the health record.");
    if (existing && !existing.data) notFound();
    const record = existing?.data;
    const zone = record?.time_zone ?? active.time_zone;
    const when = localFields(zone, record?.happened_at);
    const action = saveRecord.bind(null, record ? { id: record.id, time_zone: zone, ...when } : null);
    return <>
      <EditorHeading title={record ? "Edit health record" : "Add health record"} description={"Record an event or care note for " + active.name + "."}
        href="/timeline" back="Health timeline" />
      <div className="editor-panel">
        <ActionForm className="stack-form" action={action} submit={record ? "Save changes" : "Add health record"}>
          <input name="profile_id" type="hidden" value={active.id} />
          {record && <input name="id" type="hidden" value={record.id} />}
          <InputField label="Title" name="title" maxLength={120} required defaultValue={record?.title} />
          <Field label="Record type"><select name="category" defaultValue={record?.category ?? "note"}>
            <option value="note">Care note</option><option value="symptom">Symptom</option><option value="diagnosis">Diagnosis</option>
            <option value="procedure">Procedure</option><option value="other">Other</option>
          </select></Field>
          <div className="form-grid">
            <InputField name="date" label="Date" type="date" min="1900-01-01" max="2200-12-31" defaultValue={when.date} required />
            <InputField name="time" label="Time" type="time" defaultValue={when.time} required />
          </div>
          <TimeZoneField zone={zone} />
          <TextField name="notes" label="Details" defaultValue={record?.notes} maxLength={4000} rows={5} required />
        </ActionForm>
        {record && <div className="editor-footer"><ActionForm action={deleteRecord} confirm="Delete this health record? This cannot be undone.">
          <input name="profile_id" type="hidden" value={active.id} /><input name="id" type="hidden" value={record.id} />
          <button className="button danger small-button" type="submit"><Trash2 size={15} /> Delete record</button>
        </ActionForm></div>}
      </div>
    </>;
  }
  const filter = filters.find((item) => item.key === query.kind)?.key ?? "all";
  const page = pageNumber(query.page);
  await refreshDoses(supabase, active.id);
  let source = supabase.from("health_timeline").select("*").eq("care_profile_id", active.id);
  if (filter !== "all") source = source.eq("kind", filter);
  const result = await source.order("event_at", { ascending: false }).order("kind").order("id").range(...pagerRange(page));
  if (result.error) throw new Error("Unable to load the timeline.");
  return <>
    <PageHeading title="Health timeline" description={"Medication, visits, tests and care records for " + active.name + "."}
      action={canManage && <Link className="button primary" href="/timeline?new=1"><Plus size={18} /> Add health record</Link>} />
    <Success>{query.notice === "added" ? "Health record added." : query.notice === "saved" ? "Health record updated." : query.notice === "removed" ? "Health record deleted." : null}</Success>
    {!canManage && <ReadOnlyNote />}
    <nav className="tabs" aria-label="Timeline filters">
      {filters.map(({ key, label }) => <Link key={key} href={key === "all" ? "/timeline" : "/timeline?kind=" + key}
        aria-current={filter === key ? "page" : undefined}>{label}</Link>)}
    </nav>
    <section className="panel" aria-label="Timeline entries">
      {result.data.length ? <ul>{result.data.slice(0, pageSize).map((event) => <ActivityRow key={event.kind + event.id} event={event} details heading="h2"
        action={timelineAction(event, canManage)} />)}</ul>
        : <EmptyState icon={ClipboardList} green heading="h2" title="No activities in this view" text="Log doses, complete a visit or add a health record to build your timeline." />}
      <Pagination page={page} more={result.data.length > pageSize} href={(n) => "/timeline?kind=" + filter + "&page=" + n} />
    </section>
  </>;
}
