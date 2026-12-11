import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Bell, CalendarDays, CheckCircle2, FlaskConical, Pill, Plus, Sun, Target } from "lucide-react";
import { ActivityRow, EmptyState, IconTile, ReadOnlyNote } from "@/components/ui";
import { DoseRow } from "@/components/dose-row";
import { visitHref } from "@/lib/health-links";
import { dosesFor } from "@/lib/health-queries";
import { money } from "@/lib/portfolio";
import { dayBounds, formatDay, formatWhen, humanTimeZone, localFields } from "@/lib/schedule";
import { refreshDoses, workspace } from "@/lib/session";
import { defaultPersonalProfileName } from "@/lib/validation";

export const metadata: Metadata = { title: "Overview" };
const upcomingLimit = 4;

export default async function Dashboard() {
  const ctx = await workspace();
  const { supabase, active, canManage, isOwner, personal } = ctx;
  const day = dayBounds(active.time_zone);
  const now = new Date().toISOString();
  await refreshDoses(supabase, active.id);
  const [doses, visits, tests, activity, completed, reminders, goals] = await Promise.all([
    dosesFor(ctx).eq("superseded", false).gte("scheduled_at", day.start).lt("scheduled_at", day.end).order("scheduled_at").order("id"),
    supabase.from("appointments").select("*", { count: "exact" }).eq("care_profile_id", active.id)
      .eq("status", "scheduled").gte("scheduled_at", now).order("scheduled_at").order("id").limit(upcomingLimit),
    supabase.from("medical_tests").select("*", { count: "exact" }).eq("care_profile_id", active.id)
      .eq("status", "scheduled").gte("scheduled_at", now).order("scheduled_at").order("id").limit(upcomingLimit),
    supabase.from("health_timeline").select("*").eq("care_profile_id", active.id).order("event_at", { ascending: false }).order("id").limit(5),
    supabase.from("health_timeline").select("id", { head: true, count: "exact" }).eq("care_profile_id", active.id)
      .in("status", ["completed", "taken"]).gte("event_at", day.start).lt("event_at", day.end),
    isOwner ? supabase.from("notifications").select("id, title, body, read_at").eq("care_profile_id", active.id)
      .is("read_at", null).order("created_at", { ascending: false }).limit(3) : null,
    active.id === personal.id ? supabase.from("savings_goals").select("id,name,target_usd,saved_usd")
      .order("created_at", { ascending: false }).order("id").limit(2) : null,
  ]);
  if (doses.error || visits.error || tests.error || activity.error || completed.error || reminders?.error) throw new Error("Unable to load the overview.");
  const upcoming = [
    ...visits.data.map((visit) => ({ id: visit.id, name: visit.purpose, site: visit.hospital, time: visit.scheduled_at,
      zone: visit.time_zone, href: visitHref("appointment", visit.id), icon: CalendarDays })),
    ...tests.data.map((test) => ({ id: test.id, name: test.name, site: test.laboratory, time: test.scheduled_at,
      zone: test.time_zone, href: visitHref("test", test.id), icon: FlaskConical })),
  ].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)).slice(0, upcomingLimit);
  const stats = [
    { label: "Doses today", value: doses.data.length, icon: Pill, href: "/medications" },
    { label: "Upcoming appointments", value: visits.count ?? 0, icon: CalendarDays, href: "/appointments" },
    { label: "Upcoming medical tests", value: tests.count ?? 0, icon: FlaskConical, href: "/tests" },
    { label: "Completed today", value: completed.count ?? 0, icon: CheckCircle2, href: "/timeline" },
  ];
  const hour = Number(localFields(active.time_zone).time.slice(0, 2));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = personal.name === defaultPersonalProfileName ? "" : personal.name.trim().split(/\s+/)[0];
  return <>
    <section className="dashboard-hero">
      <div>
        <p className="hero-date"><Sun size={17} />{formatDay(day.date, { weekday: "long" })} · {humanTimeZone(active.time_zone)}</p>
        <h1>{firstName ? greeting + ", " + firstName : greeting}.</h1>
        <p className="hero-subtitle">{active.kind === "self" ? "Here’s your care at a glance." : "You’re viewing " + active.name + "’s care."}
          {!firstName && <> <Link className="text-link" href="/settings#personal-profile">Add your name</Link></>}
        </p>
        {canManage && <Link href="/medications?new=1" className="button primary small-button"><Plus size={16} /> Add medication</Link>}
      </div>
      <time className="dashboard-date-card" dateTime={day.date}>
        <strong>{Number(day.date.slice(-2))}</strong><span>{formatDay(day.date, { month: "long" })}</span>
      </time>
    </section>
    {!canManage && <ReadOnlyNote />}
    {stats.some(({ value }) => value > 0) && <div className="stat-grid">
      {stats.map(({ label, value, icon, href }) => <Link href={href} key={label} className="stat-card">
        <div className="stat-top"><IconTile icon={icon} green /><ArrowUpRight size={16} /></div>
        <strong>{value}</strong><span>{label}</span>
      </Link>)}
    </div>}
    <div className="dashboard-grid">
      <div className="section-stack">
      <section className="panel">
        <div className="panel-heading"><div><h2>Today’s medication</h2>
          <p>{doses.data.length ? doses.data.filter((dose) => dose.status === "taken").length + " of " + doses.data.length + " taken" : "Daily dose schedule"}</p>
        </div><Link href="/medications" className="text-link">View schedule <ArrowRight size={15} /></Link></div>
        {doses.data.length ? <ul>{doses.data.map((dose) => <DoseRow key={dose.id} dose={dose} profile={active.id} manage={canManage} displayZone={active.time_zone} />)}</ul>
          : <EmptyState icon={Pill} green title="No doses today" text="Your scheduled doses will appear here." />}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Recent activity</h2><p>Your latest health timeline entries</p></div>
          <Link href="/timeline" className="text-link">View timeline <ArrowRight size={15} /></Link></div>
        {activity.data.length ? <ul>{activity.data.map((event) => <ActivityRow key={event.kind + event.id} event={event} />)}</ul>
          : <EmptyState icon={CheckCircle2} green title="Activity will appear here" text="Log a dose or complete a visit to start building your history." />}
      </section>
      </div>
      <div className="section-stack">
      <section className="panel">
        <div className="panel-heading"><div><h2>Coming up</h2><p>Appointments and lab tests</p></div></div>
        {upcoming.length ? <ul className="upcoming-list">{upcoming.map((entry) => <li key={entry.href + entry.id}>
          <Link href={entry.href}><IconTile icon={entry.icon} green /><div className="row-copy">
            <time dateTime={entry.time} className="upcoming-date">{formatWhen(entry.time, entry.zone)}</time>
            <h3>{entry.name}</h3><p className="small muted wrap-content">{entry.site}</p>
          </div></Link>
        </li>)}</ul> : <EmptyState icon={CalendarDays} green title="Your calendar is clear" text="Schedule a visit or test to see it here."
          action={canManage && <Link href="/appointments?new=1" className="text-link">Schedule a visit <ArrowRight size={15} /></Link>} />}
      </section>
      {goals && <section className="panel" aria-labelledby="overview-care-fund">
        <div className="panel-heading"><h2 id="overview-care-fund">Care Fund</h2>
          <Link href="/care-fund" className="text-link">Open Care Fund <ArrowRight size={15} /></Link></div>
        {goals.error ? <p className="small muted">Savings goals are temporarily unavailable.</p> : goals.data.length ?
          <ul className="upcoming-list">{goals.data.map((goal) => <li key={goal.id}>
            <Link href={"/care-fund?edit=" + goal.id}><IconTile icon={Target} green />
              <div className="row-copy"><h3 className="wrap-content">{goal.name}</h3>
                <p className="small muted"><span className="fund-value">{money(goal.saved_usd)}</span> saved of <span className="fund-value">{money(goal.target_usd)}</span></p>
              </div>
            </Link>
          </li>)}</ul> : <EmptyState icon={Target} green title="Plan for upcoming care" text="Set a savings goal and track what you’ve put aside."
            action={<Link href="/care-fund?new=1" className="text-link">Create a savings goal <ArrowRight size={15} /></Link>} />}
      </section>}
      {isOwner && <section className="panel">
        <div className="panel-heading"><h2>Reminders</h2><Link href="/notifications" className="text-link">Open inbox <ArrowRight size={15} /></Link></div>
        {reminders?.data?.length ? <ul>{reminders.data.map((notice) => <li className="notice-row" key={notice.id}>
          <IconTile icon={Bell} /><div className="row-copy"><h3>{notice.title}</h3><p className="muted wrap-content">{notice.body}</p></div>
        </li>)}</ul> : <p className="small muted">No unread reminders for this profile.</p>}
      </section>}
      </div>
    </div>
  </>;
}
