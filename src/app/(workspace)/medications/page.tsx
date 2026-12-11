import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, CalendarDays, Clock3, Pencil, Pill, Plus, Repeat } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { DoseRow } from "@/components/dose-row";
import { TimeZoneField } from "@/components/time-zone-field";
import { MedicationForm } from "@/components/medication-form";
import { EditorHeading, EmptyState, IconTile, PageHeading, Pagination, ReadOnlyNote, ReminderDetail, Success, ZoneLabel,
  pageNumber, pageSize, pagerRange, type QueryPage } from "@/components/ui";
import { archiveMedication } from "@/lib/actions/health";
import type { Dose, Medication } from "@/lib/database.types";
import { dosesFor } from "@/lib/health-queries";
import { dayBounds, formatClock, formatDay, humanTimeZone, localFields, weekdays } from "@/lib/schedule";
import { refreshDoses, workspace } from "@/lib/session";
import { id } from "@/lib/validation";

export const metadata: Metadata = { title: "Medications" };
const upcomingDays = 7;

function frequencyText(medication: Medication) {
  if (medication.frequency === "daily") return "Every day";
  if (medication.frequency === "interval") return "Every " + medication.interval_days + " days";
  return medication.weekdays.map((day) => weekdays[day - 1].slice(0, 3)).join(", ");
}

function MedicationPlanCard({ medication, canManage, heading: Heading = "h3" }: {
  medication: Medication;
  canManage: boolean;
  heading?: "h2" | "h3";
}) {
  return <article className="list-card">
    <div className="card-top"><IconTile icon={Pill} green /><div><Heading>{medication.name}</Heading><p className="muted wrap-content">{medication.dosage}</p></div>
      {canManage && <Link className="button secondary small-button" href={"/medications?edit=" + medication.id}><Pencil size={15} /> Edit</Link>}
    </div>
    <div className="card-details">
      <span className="icon-text"><Repeat size={15} />{frequencyText(medication)}</span>
      <span className="icon-text"><Clock3 size={15} />{medication.dose_times.map(formatClock).join(", ")}</span>
      <ReminderDetail minutes={medication.reminder_minutes} /><ZoneLabel zone={medication.time_zone} />
    </div>
    <div className="card-details"><span className="icon-text"><CalendarDays size={15} />Starts {formatDay(medication.start_date)}
      {medication.end_date && <> · Ends {formatDay(medication.end_date)}</>}</span>
      {medication.refill_date && <span>Refill reminder {formatDay(medication.refill_date)}</span>}
    </div>
    {medication.instructions && <p className="muted wrap-content card-notes">{medication.instructions}</p>}
  </article>;
}

function UpcomingDoses({ doses, zone, profile }: { doses: Dose[]; zone: string; profile: string }) {
  const days = new Map<string, Dose[]>();
  for (const dose of doses) {
    const { date } = localFields(zone, dose.scheduled_at);
    const group = days.get(date);
    if (group) group.push(dose);
    else days.set(date, [dose]);
  }
  return <div className="section-stack">
    {[...days].map(([date, group]) => <div key={date}>
      <h3 className="schedule-day"><time dateTime={date}>{formatDay(date, { weekday: "long", month: "short", day: "numeric" })}</time></h3>
      <ul>{group.map((dose) => <DoseRow key={dose.id} dose={dose} profile={profile} manage={false} displayZone={zone} heading="h4" />)}</ul>
    </div>)}
  </div>;
}

export default async function Medications({ searchParams }: QueryPage) {
  const ctx = await workspace();
  const { supabase, active, canManage } = ctx;
  const query = await searchParams;
  const now = new Date().toISOString();
  const today = dayBounds(active.time_zone, now);
  const item = id.safeParse(query.edit);
  if (canManage && (query.new === "1" || item.success)) {
    const result = item.success ? await supabase.from("medications").select("*").eq("care_profile_id", active.id)
      .eq("id", item.data).is("archived_at", null).maybeSingle() : null;
    if (result?.error) throw new Error("Unable to load the medication.");
    if (result && !result.data) notFound();
    const medication = result?.data ?? undefined;
    return <>
      <EditorHeading title={medication ? "Edit medication" : "Add medication"} description={"Medication schedule for " + active.name + "."}
        href="/medications" back="Medications" />
      <div className="editor-panel">
        <MedicationForm medication={medication} profile={active.id} today={today.date}
          timeZoneField={<TimeZoneField zone={medication?.time_zone ?? active.time_zone} hint="Dose and refill times use this time zone." />} />
        {medication && <div className="editor-footer"><ActionForm action={archiveMedication} confirm="Archive this medication? Future doses and reminders will stop.">
          <input type="hidden" name="id" value={medication.id} /><input type="hidden" name="profile_id" value={active.id} />
          <button className="button danger small-button" type="submit"><Archive size={16} />Archive medication</button>
        </ActionForm></div>}
      </div>
    </>;
  }
  const dose = id.safeParse(query.dose);
  if (dose.success) {
    await refreshDoses(supabase, active.id);
    const result = await dosesFor(ctx).eq("id", dose.data).maybeSingle();
    if (result.error) throw new Error("Unable to load this dose.");
    if (!result.data) notFound();
    return <>
      <EditorHeading title="Dose details" description={humanTimeZone(result.data.time_zone)} href="/medications" back="Medications" />
      {!canManage && <ReadOnlyNote />}
      <section className="panel"><ul><DoseRow dose={result.data} profile={active.id} manage={canManage} heading="h2" /></ul></section>
    </>;
  }
  const plan = id.safeParse(query.plan);
  if (plan.success) {
    const result = await supabase.from("medications").select("*").eq("care_profile_id", active.id)
      .eq("id", plan.data).is("archived_at", null).maybeSingle();
    if (result.error) throw new Error("Unable to load this medication plan.");
    if (!result.data) notFound();
    return <>
      <EditorHeading title="Medication plan" href="/medications" back="Medications" />
      {!canManage && <ReadOnlyNote />}
      <MedicationPlanCard medication={result.data} canManage={canManage} heading="h2" />
    </>;
  }
  const history = query.view === "history";
  const upcoming = query.view === "upcoming";
  const todayView = !upcoming && !history;
  await refreshDoses(supabase, active.id, upcoming ? upcomingDays : 0);
  const lastDay = upcoming ? dayBounds(active.time_zone, now, upcomingDays) : today;
  const page = pageNumber(query.page);
  const [start, end] = pagerRange(page);
  const doseQuery = dosesFor(ctx).order("scheduled_at", { ascending: !history }).order("id");
  const filteredDoses = history ? doseQuery.neq("status", "pending")
    : doseQuery.eq("superseded", false).gte("scheduled_at", upcoming ? today.end : today.start).lt("scheduled_at", lastDay.end);
  const [doses, plansResult] = await Promise.all([
    todayView ? filteredDoses : filteredDoses.range(start, end),
    todayView ? supabase.from("medications").select("*").eq("care_profile_id", active.id).is("archived_at", null)
      .order("name").order("id").range(start, end) : null,
  ]);
  if (doses.error) throw new Error("Unable to load medication doses.");
  if (plansResult?.error) throw new Error("Unable to load medications.");
  const plans = plansResult?.data ?? [];
  const shownDoses = todayView ? doses.data : doses.data.slice(0, pageSize);
  const add = <Link href="/medications?new=1" className="button primary"><Plus size={18} /> Add medication</Link>;
  return <>
    <PageHeading title="Medications" description={"Dose schedules, refill reminders and history for " + active.name + "."} action={canManage && add} />
    <Success>{query.notice === "added" ? "Medication added." : query.notice === "saved" ? "Medication updated." : query.notice === "archived" ? "Medication archived. Its dose history is still available." : null}</Success>
    {!canManage && <ReadOnlyNote />}
    <nav className="tabs" aria-label="Medication views">
      <Link href="/medications" aria-current={todayView ? "page" : undefined}>Today</Link>
      <Link href="/medications?view=upcoming" prefetch={false} aria-current={upcoming ? "page" : undefined}>Upcoming</Link>
      <Link href="/medications?view=history" aria-current={history ? "page" : undefined}>Dose history</Link>
    </nav>
    <div className="section-stack">
      <section className="panel" aria-labelledby="dose-schedule-heading">
        <div className="panel-heading"><div><h2 id="dose-schedule-heading">{history ? "Dose history" : upcoming ? "Next seven days" : "Today’s schedule"}</h2>
          <p>{history ? "Taken, skipped, missed and cancelled doses" : upcoming ? humanTimeZone(active.time_zone) : formatDay(today.date, { dateStyle: "full" })}</p></div></div>
        {shownDoses.length ? upcoming ? <UpcomingDoses doses={shownDoses} zone={active.time_zone} profile={active.id} />
          : <ul>{shownDoses.map((dose) => <DoseRow key={dose.id} dose={dose} profile={active.id} manage={canManage}
            displayZone={history ? undefined : active.time_zone} />)}</ul>
          : <EmptyState icon={Pill} green title={history ? "No dose history" : upcoming ? "No upcoming doses" : "No doses today"}
            text={history ? "Taken, skipped and missed doses will appear here." : "Check the start dates and frequency of your medication plans."} />}
        {!todayView && <Pagination page={page} more={doses.data.length > pageSize}
          href={(n) => "/medications?view=" + (history ? "history" : "upcoming") + "&page=" + n} />}
      </section>
      {todayView && <section>
        <div className="panel-heading"><div><h2>Medication plans</h2><p>Active plans and refill dates</p></div></div>
        {plans.length ? <div className="card-stack">
          {plans.slice(0, pageSize).map((medication) => <MedicationPlanCard key={medication.id} medication={medication} canManage={canManage} />)}
        </div> : <div className="panel"><EmptyState icon={Pill} green title="No medication plans in this view" text="Set up a plan to organise your next doses." /></div>}
        <Pagination page={page} more={plans.length > pageSize} href={(n) => "/medications?page=" + n} />
      </section>}
    </div>
  </>;
}
