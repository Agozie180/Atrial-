import type { Metadata } from "next";
import { ArrowRight, Bell, BellRing, CalendarDays, CheckCheck, FlaskConical, Pill } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { InboxRefresh } from "@/components/inbox-refresh";
import { PushControl } from "@/components/push-control";
import { EmptyState, IconTile, PageHeading, Pagination, pageNumber, pageSize, pagerRange, type QueryPage } from "@/components/ui";
import { markAllRead, openNotice } from "@/lib/actions/notifications";
import { pushConfiguration } from "@/lib/push-config";
import { formatWhen } from "@/lib/schedule";
import { refreshDoses, workspace } from "@/lib/session";

export const metadata: Metadata = { title: "Notifications" };
const noticeIcon = { dose: Pill, refill: Pill, appointment: CalendarDays, test: FlaskConical };

export default async function Notifications({ searchParams }: QueryPage) {
  const { supabase, user, active, personal, unread } = await workspace();
  const query = await searchParams;
  if (active.owner_id === user.id) await refreshDoses(supabase, active.id);
  const page = pageNumber(query.page);
  const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false })
    .order("id").range(...pagerRange(page));
  if (error) throw new Error("Unable to load notifications.");
  return <>
    <InboxRefresh />
    <PageHeading title="Notifications" description="Medication, refill, appointment and test reminders." />
    <section className="panel notification-summary">
      <div className="card-top"><IconTile icon={BellRing} /><div><h2 className="subheading">Device reminders</h2>
        <p className="small muted">Get reminders on this device even when Atrial is closed.</p></div></div>
      <PushControl publicKey={pushConfiguration()?.publicKey} />
    </section>
    <section className="panel section-gap" aria-label="Reminder inbox">
      <div className="panel-heading"><h2>Reminder inbox</h2>
        {(unread > 0 || data.some((notice) => !notice.read_at)) && <ActionForm action={markAllRead}>
          <button type="submit" className="button secondary small-button"><CheckCheck size={16} />Mark all read</button>
        </ActionForm>}
      </div>
      {data.length ? <ul>{data.slice(0, pageSize).map((notice) => <li key={notice.id} className={"notice-row" + (!notice.read_at ? " unread" : "")}>
        <IconTile icon={noticeIcon[notice.kind]} />
        <div className="row-copy"><h3>{notice.title}<span className="sr-only">{notice.read_at ? "" : ", unread"}</span></h3>
          <p className="muted wrap-content">{notice.body}</p>
          <time className="small muted" dateTime={notice.created_at}>{formatWhen(notice.created_at, personal.time_zone)}</time></div>
        <ActionForm action={openNotice}>
          <input name="id" type="hidden" value={notice.id} />
          <button type="submit" className="button secondary small-button">Open <ArrowRight size={14} /></button>
        </ActionForm>
      </li>)}</ul> : <EmptyState icon={Bell} title="No reminders in this view" text="Your scheduled reminders will appear here when they’re due." />}
      <Pagination page={page} more={data.length > pageSize} href={(n) => "/notifications?page=" + n} />
    </section>
  </>;
}
