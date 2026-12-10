import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Check, Clock3, FlaskConical, MapPin, Pencil, Plus, RotateCcw, Stethoscope, Wallet, X } from "lucide-react";
import { saveAppointment, saveTest, setVisitStatus } from "@/lib/actions/health";
import type { Appointment, MedicalTest } from "@/lib/database.types";
import { visitBudgetHref } from "@/lib/health-links";
import { formatWhen, localFields } from "@/lib/schedule";
import { workspace } from "@/lib/session";
import { id } from "@/lib/validation";
import { ActionForm } from "./action-form";
import { InputField, ReminderField, TextField } from "./form-fields";
import { TimeZoneField } from "./time-zone-field";
import {
  EditorHeading, EmptyState, IconTile, PageHeading, Pagination, ReadOnlyNote, ReminderDetail, Status, Success, ZoneLabel,
  pageNumber, pageSize, pagerRange, type QueryPage,
} from "./ui";

function VisitForm({ appointment, test, isAppointment, profile, zone, followUp, now }: {
  appointment?: Appointment;
  test?: MedicalTest;
  isAppointment: boolean;
  profile: string;
  zone: string;
  followUp?: Appointment;
  now: string;
}) {
  const entry = appointment ?? test;
  const timeZone = entry?.time_zone ?? zone;
  const nextHour = new Date(Math.max(Date.parse(now), followUp ? Date.parse(followUp.scheduled_at) : 0) + 60 * 60 * 1000);
  nextHour.setUTCSeconds(0, 0);
  const local = localFields(timeZone, entry?.scheduled_at ?? nextHour.toISOString());
  const save = isAppointment ? saveAppointment : saveTest;
  const action = save.bind(null, entry ? { id: entry.id, time_zone: timeZone, ...local } : null);
  const label = entry ? "Save changes" : isAppointment ? "Schedule appointment" : "Schedule medical test";
  return <ActionForm action={action} className="stack-form" submit={label}>
    <input type="hidden" name="profile_id" value={profile} />
    {entry && <input type="hidden" name="id" value={entry.id} />}
    {followUp && <input type="hidden" name="follow_up_to" value={followUp.id} />}
    {isAppointment ? <>
      <InputField name="purpose" label="Appointment purpose" defaultValue={appointment?.purpose} maxLength={120}
        required placeholder="e.g. Annual check-up" />
      <div className="form-grid">
        <InputField name="hospital" label="Hospital or clinic" defaultValue={appointment?.hospital ?? followUp?.hospital} maxLength={120} required />
        <InputField name="doctor" label="Doctor (optional)" defaultValue={appointment?.doctor ?? followUp?.doctor ?? ""} maxLength={120} />
      </div>
      <InputField name="address" label="Address or location (optional)" defaultValue={appointment?.address ?? followUp?.address ?? ""} maxLength={240} />
    </> : <>
      <InputField name="name" label="Test name" defaultValue={test?.name} placeholder="e.g. Full blood count" maxLength={120} required />
      <InputField name="laboratory" label="Laboratory or clinic" defaultValue={test?.laboratory} maxLength={120} required />
    </>}
    <div className="form-grid">
      <InputField name="date" label="Date" type="date" min="1900-01-01" max="2200-12-31" defaultValue={local.date} required />
      <InputField name="time" label="Time" type="time" defaultValue={local.time} required />
      <TimeZoneField zone={timeZone} hint="Enter the date and time for this location." />
      <ReminderField value={entry ? entry.reminder_minutes : 1440} />
    </div>
    <TextField name="notes" label={isAppointment ? "Visit notes (optional)" : "Preparation or notes (optional)"} defaultValue={entry?.notes ?? ""} maxLength={2000} />
    {test && <TextField name="result_notes" label="Result notes (optional)" defaultValue={test.result_notes ?? ""} maxLength={2000} />}
  </ActionForm>;
}

function VisitCard({ entry, canManage, canPlan, profile, now, parentName, goalId }: {
  entry: Appointment | MedicalTest;
  canManage: boolean;
  canPlan: boolean;
  profile: string;
  now: string;
  parentName?: string;
  goalId?: string;
}) {
  const appointment = "purpose" in entry ? entry : undefined;
  const test = "laboratory" in entry ? entry : undefined;
  const name = "purpose" in entry ? entry.purpose : entry.name;
  const site = "hospital" in entry ? entry.hospital : entry.laboratory;
  const status = entry.status === "scheduled" && Date.parse(entry.scheduled_at) < Date.parse(now) ? "overdue" : entry.status;
  const href = appointment ? "/appointments" : "/tests";
  return <article className="list-card" id={"entry-" + entry.id}>
    <div className="entry-top">
      <IconTile icon={appointment ? CalendarDays : FlaskConical} tone={appointment ? "sky" : "lilac"} />
      <div>
        <h2>{name}</h2><p className="muted wrap-content">{site}</p>
        {appointment?.follow_up_to && <p className="muted wrap-content">{parentName ? "Follow-up to " + parentName : "Follow-up visit"}</p>}
      </div>
      <Status status={status} />
    </div>
    <div className="card-details">
      <span className="icon-text"><Clock3 size={16} /><time dateTime={entry.scheduled_at}>{formatWhen(entry.scheduled_at, entry.time_zone)}</time></span>
      <ZoneLabel zone={entry.time_zone} />
      {appointment?.doctor && <span className="icon-text wrap-content"><Stethoscope size={16} />{appointment.doctor}</span>}
      {appointment?.address && <span className="icon-text wrap-content"><MapPin size={16} />{appointment.address}</span>}
      {entry.status === "scheduled" && <ReminderDetail minutes={entry.reminder_minutes} />}
      {entry.completed_at && <span>Completed <time dateTime={entry.completed_at}>{formatWhen(entry.completed_at, entry.time_zone)}</time></span>}
    </div>
    {(entry.notes || test?.result_notes) && <details className="card-notes">
      <summary>View {test?.result_notes ? "notes and results" : "notes"}</summary>
      {entry.notes && <p className="muted wrap-content">{entry.notes}</p>}
      {test?.result_notes && <p className="muted wrap-content"><strong>Result notes</strong><br />{test.result_notes}</p>}
    </details>}
    {canManage && <div className="card-actions">
      <Link className="button secondary small-button" href={href + "?edit=" + entry.id}><Pencil size={15} />Edit</Link>
      {goalId ? <Link className="button secondary small-button"
        href={"/care-fund?edit=" + goalId} aria-label={"View savings goal for " + name}>
        <Wallet size={15} />View savings goal
      </Link> : canPlan && entry.status === "scheduled" && <Link className="button secondary small-button"
        href={visitBudgetHref(appointment ? "appointment" : "test", entry.id)} aria-label={"Plan cost for " + name}>
        <Wallet size={15} />Plan cost
      </Link>}
      {appointment && appointment.status !== "cancelled" &&
        <Link className="button secondary small-button" href={href + "?followUp=" + entry.id}><Plus size={15} />Follow-up</Link>}
      <ActionForm action={setVisitStatus}>
        <input type="hidden" name="profile_id" value={profile} />
        <input type="hidden" name="id" value={entry.id} />
        <input type="hidden" name="kind" value={appointment ? "appointment" : "test"} />
        {entry.status === "scheduled" ? <>
          <button className="button secondary small-button" name="status" value="completed" type="submit"><Check size={15} /> Mark complete</button>
          <button className="button secondary small-button" name="status" value="cancelled" type="submit"><X size={15} /> Cancel</button>
        </> : <button className="button secondary small-button" name="status" value="scheduled" type="submit"><RotateCcw size={15} /> Restore schedule</button>}
      </ActionForm>
    </div>}
  </article>;
}

export async function VisitPage({ kind, searchParams }: QueryPage & { kind: "appointment" | "test" }) {
  const query = await searchParams;
  const { supabase, active, canManage, isOwner } = await workspace();
  const isAppointment = kind === "appointment";
  const href = isAppointment ? "/appointments" : "/tests";
  const label = isAppointment ? "Appointments" : "Medical tests";
  const singular = isAppointment ? "appointment" : "medical test";
  const icon = isAppointment ? CalendarDays : FlaskConical;
  const entriesQuery = () => isAppointment ? supabase.from("appointments").select("*") : supabase.from("medical_tests").select("*");
  const edit = id.safeParse(query.edit);
  const follow = id.safeParse(query.followUp);
  const detail = id.safeParse(query.entry);
  const now = new Date().toISOString();
  if (canManage && (query.new === "1" || edit.success || (isAppointment && follow.success))) {
    const appointment = edit.success && isAppointment ? await supabase.from("appointments").select("*")
      .eq("care_profile_id", active.id).eq("id", edit.data).maybeSingle() : null;
    const test = edit.success && !isAppointment ? await supabase.from("medical_tests").select("*")
      .eq("care_profile_id", active.id).eq("id", edit.data).maybeSingle() : null;
    const parent = !edit.success && isAppointment && follow.success ? await supabase.from("appointments").select("*")
      .eq("care_profile_id", active.id).eq("id", follow.data).neq("status", "cancelled").maybeSingle() : null;
    if (appointment?.error || test?.error || parent?.error) throw new Error("Unable to load scheduling details.");
    if ((appointment && !appointment.data) || (test && !test.data) || (parent && !parent.data)) notFound();
    const entry = appointment?.data ?? test?.data;
    const title = entry ? "Edit " + singular : parent?.data ? "Schedule follow-up" : "Schedule " + singular;
    return <>
      <EditorHeading title={title} description={parent?.data ? "Follow-up to " + parent.data.purpose + "." : "Care profile for " + active.name + "."}
        href={href} back={label} />
      <div className="editor-panel">
        <VisitForm appointment={appointment?.data ?? undefined} test={test?.data ?? undefined}
          isAppointment={isAppointment} profile={active.id} zone={active.time_zone} followUp={parent?.data ?? undefined} now={now} />
      </div>
    </>;
  }
  const history = query.view === "history";
  const page = pageNumber(query.page);
  const range = pagerRange(page);
  const source = entriesQuery().eq("care_profile_id", active.id);
  const result = await (detail.success ? source.eq("id", detail.data) :
    (history ? source.or("status.neq.scheduled,scheduled_at.lt." + now)
      : source.eq("status", "scheduled").gte("scheduled_at", now))
      .order("scheduled_at", { ascending: !history }).order("id").range(...range));
  if (result.error) throw new Error("Unable to load " + label.toLowerCase() + ".");
  const entries = result.data.slice(0, pageSize);
  if (detail.success && !entries.length) notFound();
  const parents = [...new Set(entries.flatMap((entry) => "follow_up_to" in entry && entry.follow_up_to ? [entry.follow_up_to] : []))];
  const goalColumn = isAppointment ? "appointment_id" : "medical_test_id";
  const [followUps, linkedGoals] = await Promise.all([
    parents.length ? supabase.from("appointments").select("id, purpose").eq("care_profile_id", active.id).in("id", parents) : null,
    isOwner && entries.length ? supabase.from("savings_goals").select("id,appointment_id,medical_test_id")
      .in(goalColumn, entries.map((entry) => entry.id)) : null,
  ]);
  if (followUps?.error || linkedGoals?.error) throw new Error("Unable to load visit details.");
  const parentNames = new Map<string, string>();
  followUps?.data.forEach((parent) => parentNames.set(parent.id, parent.purpose));
  const goalIds = new Map(linkedGoals?.data.map((goal) => [goal[goalColumn], goal.id]));
  const cards = entries.map((entry) => <VisitCard key={entry.id} entry={entry} canManage={canManage} canPlan={isOwner} profile={active.id} now={now}
    goalId={goalIds.get(entry.id)}
    parentName={"follow_up_to" in entry && entry.follow_up_to ? parentNames.get(entry.follow_up_to) : undefined} />);
  if (detail.success) return <>
    <EditorHeading title={isAppointment ? "Appointment details" : "Medical test details"} href={href} back={label} />
    {!canManage && <ReadOnlyNote />}
    <div className="card-stack">{cards}</div>
  </>;
  const add = <Link href={href + "?new=1"} className="button primary"><Plus size={18} /> Schedule {singular}</Link>;
  return <>
    <PageHeading title={label} description={(isAppointment ? "Hospital visits and follow-ups for " : "Lab tests and test history for ") + active.name + "."}
      action={canManage && add} />
    <Success>{query.notice === "added" ? (isAppointment ? "Appointment scheduled." : "Medical test scheduled.") :
      query.notice === "saved" ? "Changes saved." : query.notice === "completed" ? "Marked complete." :
        query.notice === "cancelled" ? "Schedule cancelled." : query.notice === "restored" ? "Schedule restored." : null}</Success>
    {!canManage && <ReadOnlyNote />}
    <nav className="tabs" aria-label={label + " views"}>
      <Link href={href} aria-current={!history ? "page" : undefined}>Upcoming</Link>
      <Link href={href + "?view=history"} aria-current={history ? "page" : undefined}>History</Link>
    </nav>
    {entries.length ? <div className="card-stack">{cards}</div> : <div className="panel"><EmptyState icon={icon} heading="h2"
      title={history ? "No items in this view" : isAppointment ? "No upcoming appointments" : "No upcoming tests"}
      text={history ? "Past, completed and cancelled items are recorded here." :
        isAppointment ? "Schedule your next visit to keep the details and reminders together." : "Schedule a test to track your preparation and results."} /></div>}
    <Pagination page={page} more={result.data.length > pageSize} href={(n) => href + "?view=" + (history ? "history" : "upcoming") + "&page=" + n} />
  </>;
}
