import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { ProfileForm } from "@/components/profile-form";
import { IconTile, PageHeading, Success, type QueryPage } from "@/components/ui";
import { workspace } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function Settings({ searchParams }: QueryPage) {
  const { user, personal } = await workspace();
  const query = await searchParams;
  return <>
    <PageHeading title="Settings" description="Manage your personal profile and account." />
    <Success>{query.notice === "saved" ? "Profile updated." : null}</Success>
    <div className="settings-grid">
      <section className="panel section-stack"><h2 className="subheading">Personal profile</h2>
        <ProfileForm profile={personal} zone={personal.time_zone} />
      </section>
      <section className="panel section-stack"><div className="card-top"><IconTile icon={LockKeyhole} /><div>
        <h2 className="subheading">Account</h2><p className="muted wrap-content">{user.email}</p></div></div>
        <Link className="text-link" href="/forgot-password">Reset password <ArrowRight size={15} /></Link>
        <Link className="text-link" href="/notifications">Device reminders <ArrowRight size={15} /></Link>
      </section>
    </div>
  </>;
}
