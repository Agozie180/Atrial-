import Link from "next/link";
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, Bell, CalendarDays, Check, CheckCircle2, ClipboardList,
  FlaskConical, HeartPulse, Pill, type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { TimelineEvent } from "@/lib/database.types";
import { formatWhen, humanTimeZone, reminderLabel } from "@/lib/schedule";

export function Brand({ href = "/" }: { href?: string }) {
  return <Link href={href} className="brand" aria-label="Atrial home"><span className="brand-mark"><HeartPulse size={23} strokeWidth={2} /></span><span>atrial<span className="brand-period">.</span></span></Link>;
}

export function PageHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

export function EditorHeading({ title, description, href, back }: { title: string; description?: string; href: string; back: string }) {
  return <>
    <Link className="back-link" href={href}><ArrowLeft size={16} />{back}</Link>
    <PageHeading title={title} description={description} />
  </>;
}

export function EmptyState({ icon, green, title, text, action, heading: Heading = "h3" }: {
  icon: LucideIcon;
  green?: boolean;
  title: string;
  text: string;
  action?: ReactNode;
  heading?: "h2" | "h3";
}) {
  return <div className="empty-state">
    <IconTile icon={icon} green={green} size={22} />
    <Heading>{title}</Heading><p>{text}</p>{action}
  </div>;
}

export function Success({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="status" className="page-message"><CheckCircle2 size={18} /> {children}</p>;
}

const statusNames: Record<string, string> = {
  pending: "Scheduled", scheduled: "Scheduled", taken: "Taken", skipped: "Skipped", missed: "Missed",
  completed: "Completed", cancelled: "Cancelled", overdue: "Past due",
  note: "Care note", symptom: "Symptom", diagnosis: "Diagnosis", procedure: "Procedure", other: "Other",
};

export function Status({ status }: { status: string }) {
  return <span className={"status status-" + status}>
    {status === "taken" && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
    {statusNames[status] ?? status}
  </span>;
}

export function IconTile({ icon: Icon, green, size = 21 }: { icon: LucideIcon; green?: boolean; size?: number }) {
  return <span className={green ? "icon-tile icon-tile-green" : "icon-tile"}><Icon aria-hidden="true" size={size} strokeWidth={1.8} /></span>;
}

export const eventStyles = {
  appointment: { icon: CalendarDays, label: "Appointment" },
  test: { icon: FlaskConical, label: "Medical test" },
  medication: { icon: Pill, label: "Medication" },
  record: { icon: ClipboardList, label: "Health record" },
};

export function ActivityRow({ event, details = false, action, heading: Heading = "h3" }: {
  event: TimelineEvent;
  details?: boolean;
  action?: ReactNode;
  heading?: "h2" | "h3";
}) {
  const style = eventStyles[event.kind];
  return <li className="activity-row">
    <IconTile icon={style.icon} green />
    <div className="row-copy">
      <p className="small muted">{style.label}</p><Heading>{event.title}</Heading>
      {(details || event.kind !== "record") && <p className="wrap-content muted">{event.detail}</p>}
    </div>
    <div className="row-meta"><Status status={event.status} /><time dateTime={event.event_at}>{formatWhen(event.event_at, event.time_zone)}</time>{action}</div>
  </li>;
}

export function ReminderDetail({ minutes }: { minutes: number | null }) {
  return <span className="icon-text small muted"><Bell size={15} />{minutes === null ? "Reminder off" : reminderLabel(minutes)}</span>;
}

export function ZoneLabel({ zone }: { zone: string }) {
  return <span className="small muted">{humanTimeZone(zone)}</span>;
}

export type QueryParams = Record<string, string | string[] | undefined>;
export type QueryPage = { searchParams: Promise<QueryParams> };
export const pageSize = 20;

export function pageNumber(raw: QueryParams[string]) {
  return typeof raw === "string" && /^\d{1,6}$/.test(raw) ? Math.max(1, Number(raw)) : 1;
}

export function pagerRange(page: number): [number, number] {
  const start = (page - 1) * pageSize;
  return [start, start + pageSize];
}

export function Pagination({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) {
  if (!more && page === 1) return null;
  return <nav className="pager" aria-label="Pagination">
    {page > 1 && <Link className="button secondary small-button" href={href(page - 1)}><ArrowLeft size={15} />Previous</Link>}
    <span className="small muted">Page {page}</span>
    {more && <Link className="button secondary small-button" href={href(page + 1)}>Next<ArrowRight size={15} /></Link>}
  </nav>;
}

export function ReadOnlyNote() {
  return <p className="read-only-note"><ArrowDownLeft size={16} /> You have view access to this care profile.</p>;
}
