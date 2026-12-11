import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, FlaskConical, HeartHandshake, Pill } from "lucide-react";
import { DemoEarn } from "@/components/demo-earn";
import { GetStarted } from "@/components/get-started";
import { PublicAuth } from "@/components/public-auth";
import { Brand, IconTile, Status, type QueryPage } from "@/components/ui";
import { session } from "@/lib/session";

export const metadata: Metadata = { title: "Judge demo" };

export default async function Demo({ searchParams }: QueryPage) {
  const account = await session();
  const demo = <div className="public-site">
    <header className="public-header"><div className="public-container public-nav"><Brand />
      {account ? <Link href="/dashboard" className="text-link">Open Atrial</Link> :
        <GetStarted className="button primary compact" />}
    </div></header>
    <main className="public-container demo-page section-stack">
      <section className="panel demo-banner"><h1>Atrial judge demo</h1><p>Explore sample healthcare records, example savings and simulated wallet activity without an account.</p>
        <nav aria-label="Demo sections" className="wallet-controls"><a className="button secondary small-button" href="#demo-care">Care overview</a>
          <a className="button secondary small-button" href="#demo-family">Family care</a><a className="button secondary small-button" href="#demo-fund">Care Fund</a></nav></section>
      <div className="family-grid">
        <section id="demo-care" className="panel section-stack"><h2 className="subheading">Maya’s care overview</h2>
          <div className="activity-row"><IconTile icon={Pill} green /><div className="row-copy"><h3>Morning vitamin</h3><p className="small muted">One tablet with breakfast · 8:00 AM</p></div><Status status="taken" /></div>
          <div className="activity-row"><IconTile icon={CalendarDays} green /><div className="row-copy"><h3>Eye exam</h3><p className="small muted">Example Clinic · Tuesday at 10:30 AM</p></div><Status status="scheduled" /></div>
          <div className="activity-row"><IconTile icon={FlaskConical} green /><div className="row-copy"><h3>Annual blood test</h3><p className="small muted">Follow-up results added to the sample timeline.</p></div><Status status="completed" /></div>
        </section>
        <section id="demo-family" className="panel section-stack"><h2 className="subheading">Family care</h2>
          <div className="activity-row"><IconTile icon={HeartHandshake} green /><div className="row-copy"><h3>Jordan’s care profile</h3><p className="small muted">Dependant · Example profile</p></div></div>
          <details className="card-notes"><summary>Sample caregiver access</summary><p className="small muted">Sam can view care. Maya manages invitations and can revoke access. Sam can leave the shared profile.</p></details>
          <details className="card-notes"><summary>Sample timeline and reminder</summary><p className="small muted">Eye exam reminder at 8:30 AM. The inbox opens the appointment in the selected care profile.</p></details>
        </section>
      </div>
      <section id="demo-fund" className="panel section-stack"><h2 className="subheading">Care Fund</h2>
        <div className="goal-card"><h3>Eye exam</h3><p className="small muted">Sample target <span className="fund-value">$100.00</span> · <span className="fund-value">$25.00</span> recorded saved · <span className="fund-value">$75.00</span> left to save</p>
          <progress className="goal-progress" value={25} max={100} aria-label="Sample savings progress" />
          <p className="small muted">Practice with the simulated wallet below. The recorded <span className="fund-value">$25.00</span> stays separate from its earning position.</p></div>
      </section>
      <DemoEarn />
    </main>
  </div>;
  return account ? demo : <PublicAuth query={await searchParams}>{demo}</PublicAuth>;
}
