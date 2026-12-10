import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, HeartHandshake, Plus, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { CopyInvite } from "@/components/copy-invite";
import { Field, InputField } from "@/components/form-fields";
import { ProfileForm } from "@/components/profile-form";
import { EditorHeading, EmptyState, IconTile, PageHeading, Success, ZoneLabel, type QueryPage } from "@/components/ui";
import { acceptInvite, inviteCaregiver, removeCaregiver, revokeInvite, switchProfile } from "@/lib/actions/family";
import type { CaregiverAccess, CaregiverInvite } from "@/lib/database.types";
import { formatWhen } from "@/lib/schedule";
import { workspace } from "@/lib/session";
import { id } from "@/lib/validation";

export const metadata: Metadata = { title: "Family care" };

function accessLabel(permission: CaregiverAccess["permission"]) {
  return permission === "manage" ? "Can manage care" : "Can view care";
}

function Sharing({ profile, members, invites, zone }: { profile: string; members: CaregiverAccess[]; invites: CaregiverInvite[]; zone: string }) {
  return <details className="card-notes sharing">
    <summary>Manage caregiver access</summary>
    <div className="section-stack">
      {members.length > 0 && <ul className="section-stack" aria-label="Caregivers">
        {members.map((member) => <li key={member.caregiver_id} className="list-card">
          <strong className="wrap-content">{member.recipient_email}</strong>
          <p className="small muted">{accessLabel(member.permission)}</p>
          <div className="card-actions"><ActionForm action={removeCaregiver} confirm="Remove this caregiver’s access?">
            <input type="hidden" name="profile_id" value={profile} /><input type="hidden" name="member_id" value={member.caregiver_id} />
            <button type="submit" className="button danger small-button">Remove access</button>
          </ActionForm></div>
        </li>)}
      </ul>}
      {invites.length > 0 && <ul className="section-stack" aria-label="Pending invitations">
        {invites.map((invite) => <li key={invite.id} className="list-card">
          <strong className="wrap-content">{invite.recipient_email ?? "Single-use shareable link"}</strong>
          <p className="small muted">{accessLabel(invite.permission)} · expires {formatWhen(invite.expires_at, zone)}</p>
          <CopyInvite invite={invite.id} />
          <div className="card-actions"><ActionForm action={revokeInvite} pendingLabel="Revoking invitation…">
            <input type="hidden" name="invite_id" value={invite.id} />
            <button type="submit" className="button danger small-button">Revoke invitation</button>
          </ActionForm></div>
        </li>)}
      </ul>}
      <ActionForm className="stack-form" action={inviteCaregiver} submit="Create invitation link">
        <input type="hidden" name="profile_id" value={profile} />
        <p className="small muted">Share a single-use link for this dependant. The first person with the link who signs in with a verified email can claim it.</p>
        <InputField name="email" label="Caregiver’s email (optional)" type="email" autoComplete="off" maxLength={254} />
        <p className="small muted">Enter an email only if you want to restrict who can accept.</p>
        <Field label="Access level"><select name="access_level"><option value="view">Can view care</option>
          <option value="manage">Can manage care</option></select></Field>
      </ActionForm>
    </div>
  </details>;
}

export default async function Family({ searchParams }: QueryPage) {
  const { supabase, user, personal, active, profiles } = await workspace();
  const query = await searchParams;
  const owned = profiles.filter((profile) => profile.kind === "dependant" && profile.owner_id === user.id);
  const shared = profiles.filter((profile) => profile.owner_id !== user.id);
  const editing = id.safeParse(query.edit);
  if (query.new === "1" || editing.success) {
    const profile = editing.success ? owned.find((item) => item.id === editing.data) : undefined;
    if (editing.success && !profile) notFound();
    return <>
      <EditorHeading title={profile ? "Edit dependant" : "Add a dependant"} description="Keep their healthcare in a separate care profile."
        back="Family care" href="/family" />
      <section className="editor-panel"><ProfileForm profile={profile} zone={personal.time_zone} /></section>
    </>;
  }
  const [access, invites] = await Promise.all([
    supabase.from("caregiver_access").select("*").order("granted_at"),
    supabase.from("caregiver_invites").select("*").is("accepted_at", null).is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }),
  ]);
  if (access.error || invites.error) throw new Error("Unable to load caregiver access.");
  const ownedIds = new Set(owned.map((profile) => profile.id));
  const incoming = invites.data.filter((invite) => !ownedIds.has(invite.care_profile_id));
  const add = <Link className="button primary" href="/family?new=1"><Plus size={18} /> Add dependant</Link>;
  return <>
    <PageHeading title="Family care" description="Keep care organised for each person and choose who can help." action={add} />
    <Success>{query.notice === "added" ? "Dependant added." : query.notice === "saved" ? "Profile updated." :
      query.notice === "accepted" ? "Invitation accepted. You can now open the shared profile." : query.notice === "revoked" ? "Caregiver access removed." :
        query.notice === "invitation-revoked" ? "Invitation revoked." : null}</Success>
    <div className="family-grid">
      <section className="section-stack">
        <h2 className="subheading">Profiles you manage</h2>
        {owned.map((profile) => <article className="list-card" key={profile.id}>
          <div className="card-top"><IconTile icon={UserRound} /><div><h3>{profile.name}</h3><p className="muted wrap-content">{profile.relationship}</p></div></div>
          <div className="card-details"><ZoneLabel zone={profile.time_zone} /></div>
          <div className="card-actions">
            {active.id !== profile.id && <ActionForm action={switchProfile}>
              <input type="hidden" name="profile_id" value={profile.id} />
              <button type="submit" className="button secondary small-button">Open profile <ArrowRight size={15} /></button>
            </ActionForm>}
            {active.id === profile.id && <Link className="button secondary small-button" href="/dashboard">View overview <ArrowRight size={15} /></Link>}
            <Link className="button secondary small-button" href={"/family?edit=" + profile.id}>Edit profile</Link>
          </div>
          <Sharing profile={profile.id} zone={personal.time_zone}
            members={access.data.filter((item) => item.care_profile_id === profile.id)}
            invites={invites.data.filter((item) => item.care_profile_id === profile.id)} />
        </article>)}
        {!owned.length && <div className="panel"><EmptyState icon={UsersRound} title="No dependants yet"
          text="Add a profile for someone you help care for." /></div>}
      </section>
      <section className="section-stack">
        <h2 className="subheading">Shared with you</h2>
        {shared.map((profile) => {
          const membership = access.data.find((entry) => entry.care_profile_id === profile.id && entry.caregiver_id === user.id);
          return <article className="list-card" key={profile.id}>
            <div className="card-top"><IconTile icon={HeartHandshake} tone="sky" /><div><h3>{profile.name}</h3>
              {membership && <p className="muted">{accessLabel(membership.permission)}</p>}</div></div>
            <div className="card-actions">
              <ActionForm action={switchProfile}><input type="hidden" name="profile_id" value={profile.id} />
                <button type="submit" className="button secondary small-button">Open profile <ArrowRight size={15} /></button>
              </ActionForm>
              <ActionForm action={removeCaregiver} confirm="Leave this shared profile? Its owner can invite you again.">
                <input type="hidden" name="profile_id" value={profile.id} /><input type="hidden" name="member_id" value={user.id} />
                <button type="submit" className="button danger small-button">Leave profile</button>
              </ActionForm>
            </div>
          </article>;
        })}
        {incoming.map((invite) => <article className="list-card" key={invite.id}>
          <div className="card-top"><IconTile icon={ShieldCheck} tone="sky" /><div><h3>Caregiver invitation</h3>
            <p className="muted">{accessLabel(invite.permission)} · expires {formatWhen(invite.expires_at, personal.time_zone)}</p></div></div>
          <div className="card-actions"><ActionForm action={acceptInvite}>
            <input type="hidden" name="invite_id" value={invite.id} />
            <button type="submit" className="button primary small-button">Accept invitation</button>
          </ActionForm></div>
        </article>)}
        {!shared.length && !incoming.length && <div className="panel"><EmptyState icon={HeartHandshake} title="No shared profiles"
          text="Open a shareable invitation link to accept it. Invitations addressed to your verified email also appear here." /></div>}
      </section>
    </div>
  </>;
}
