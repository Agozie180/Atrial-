"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Bell, CalendarDays, ChevronDown, FlaskConical, HeartHandshake, LayoutDashboard, List, Menu, Pill,
  Settings2, Target, X,
} from "lucide-react";
import { switchProfile } from "@/lib/actions/family";
import type { CareProfile } from "@/lib/database.types";
import { ActionForm } from "./action-form";
import { Brand } from "./ui";

const health = [
  { href: "/dashboard", title: "Overview", icon: LayoutDashboard },
  { href: "/medications", title: "Medications", icon: Pill },
  { href: "/appointments", title: "Appointments", icon: CalendarDays },
  { href: "/tests", title: "Medical tests", icon: FlaskConical },
  { href: "/timeline", title: "Health timeline", icon: List },
];
const planning = [
  { href: "/care-fund", title: "Care Fund", icon: Target },
  { href: "/family", title: "Family care", icon: HeartHandshake },
];
const account = [
  { href: "/notifications", title: "Notifications", icon: Bell },
  { href: "/settings", title: "Settings", icon: Settings2 },
];

type NavProfile = Pick<CareProfile, "id" | "kind" | "name">;

function AccountAvatar({ initials, photo, className = "", size = 38 }: {
  initials: string;
  photo: string | null;
  className?: string;
  size?: number;
}) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  return <span className={className ? "avatar " + className : "avatar"} aria-hidden="true">
    {initials}
    {photo && photo !== failedPhoto && <Image src={photo} alt="" width={size} height={size} className="avatar-photo"
      unoptimized referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />}
  </span>;
}

export function AppNavigation({ active, profiles, personalName, avatarUrl, unread, signOutControl }: {
  active: NavProfile;
  profiles: NavProfile[];
  personalName: string;
  avatarUrl: string | null;
  unread: number;
  signOutControl: React.ReactNode;
}) {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState(active.id);
  const title = [...health, ...planning, ...account].find((item) => item.href === path)?.title ?? "Workspace";
  const initials = personalName.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

  useEffect(() => {
    if (!menu) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenu(false);
      menuToggle.current?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [menu]);

  function links(items: typeof health) {
    return items.map(({ href, title, icon: Icon }) => <Link href={href} key={href} prefetch={false}
      className={"nav-link" + (path === href ? " selected" : "")} aria-current={path === href ? "page" : undefined}
      onClick={() => setMenu(false)}>
      <Icon size={19} strokeWidth={1.85} /><span>{title}</span>
      {href === "/notifications" && unread > 0 && <span className="nav-count" aria-label={unread + " unread"}>{unread > 99 ? "99+" : unread}</span>}
    </Link>);
  }
  return <>
    <header className="app-topbar">
      <div className="mobile-app-brand"><Brand href="/dashboard" /></div>
      <span className="app-crumb"><span>My workspace</span><span aria-hidden="true">/</span><strong>{title}</strong></span>
      <div className="topbar-actions">
        <Link href="/notifications" className="icon-button bell-button" aria-label={unread ? "Notifications, " + unread + " unread" : "Notifications"}>
          <Bell size={20} strokeWidth={1.8} />{unread > 0 && <span className="unread-dot" />}
        </Link>
        <AccountAvatar className="top-avatar" initials={initials} photo={avatarUrl} />
        <button type="button" ref={menuToggle} onClick={() => setMenu(!menu)} className="icon-button mobile-menu" aria-label={menu ? "Close menu" : "Open menu"}
          aria-expanded={menu} aria-controls="workspace-navigation">{menu ? <X size={22} /> : <Menu size={22} />}</button>
      </div>
    </header>
    <aside id="workspace-navigation" className={"app-sidebar" + (menu ? " menu-open" : "")}>
      <div className="sidebar-brand"><Brand href="/dashboard" /></div>
      <div className="profile-picker" key={active.id}>
        <AccountAvatar className="picker-avatar" initials={active.name.slice(0, 1).toUpperCase()}
          photo={active.kind === "self" ? avatarUrl : null} size={33} />
        <ActionForm action={switchProfile} className="picker-form">
          <label htmlFor="profile-picker">Care profile</label>
          <div className="select-wrap">
            <select name="profile_id" id="profile-picker" defaultValue={active.id}
              onChange={(event) => setSelected(event.currentTarget.value)}>
              {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.kind === "self" ? "My health" : profile.name}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </div>
          {selected !== active.id && <button className="text-button" type="submit">Switch profile</button>}
        </ActionForm>
      </div>
      <nav className="workspace-links" aria-label="Workspace">
        <p>My health</p>{links(health)}
        <p>Care &amp; planning</p>{links(planning)}
        <p>Account</p>{links(account)}
      </nav>
      <div className="sidebar-account">
        <AccountAvatar initials={initials} photo={avatarUrl} /><span className="account-name">{personalName}</span>{signOutControl}
      </div>
    </aside>
  </>;
}
