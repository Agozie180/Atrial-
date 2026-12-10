import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, CalendarDays, FlaskConical, HeartHandshake, LockKeyhole,
  Pill, Wallet,
} from "lucide-react";
import { Brand, IconTile } from "@/components/ui";
import { authLink } from "@/lib/auth-paths";
import { session } from "@/lib/session";

const features = [
  { icon: Pill, tone: "mint", title: "Medication routines", text: "Set dose times, record what you’ve taken and get a reminder when a refill is due." },
  { icon: CalendarDays, tone: "sky", title: "Hospital appointments", text: "Keep your visit details together, get reminders before you go and schedule follow-ups." },
  { icon: FlaskConical, tone: "lilac", title: "Tests & health records", text: "Plan lab tests, keep your notes and see how everything fits into your health timeline." },
];

export default async function Home() {
  if (await session()) redirect("/dashboard");
  return <div className="public-site">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="public-header">
      <div className="public-container public-nav">
        <Brand />
        <nav aria-label="Explore Atrial" className="public-nav-links">
          <a href="#features">Features</a><a href="#family-care">Family care</a><a href="#care-fund">Care Fund</a>
        </nav>
        <div className="public-nav-actions"><Link href="/sign-in" className="public-signin">Sign in</Link>
          <Link href="/sign-up" className="button primary compact">Get started<ArrowUpRight size={16} /></Link></div>
      </div>
    </header>
    <main id="main-content">
      <section className="public-container hero">
        <div className="hero-copy">
          <p className="hero-label"><span /> Personal healthcare organisation</p>
          <h1>Your health.<br />Your schedule.<br /><em>Your peace of mind.</em></h1>
          <p className="hero-description">Organise medications, appointments and medical tests, and plan for care expenses in one private workspace for you and your family.</p>
          <div className="hero-actions">
            <Link href="/sign-up" className="button primary">Create your account <ArrowRight size={18} /></Link>
            <Link href="/demo" className="button secondary">Try the judge demo <ArrowRight size={17} /></Link>
          </div>
        </div>
        <div className="hero-art">
          <Image src="/care-morning.webp" alt="A woman taking a quiet moment by a sunlit window" fill
            sizes="(max-width: 760px) 93vw, (max-width: 1200px) 48vw, 590px" preload />
          <div className="hero-photo-note">
            <span className="photo-note-icon"><LockKeyhole size={19} /></span>
            <span><strong>Choose who can see care</strong><small>Share a dependant profile with trusted caregivers.</small></span>
          </div>
        </div>
      </section>
      <section className="home-features" id="features">
        <div className="public-container">
          <div className="section-intro"><h2>Make room for better days.</h2>
            <p>Know what’s coming up and keep a history of what you’ve done.</p></div>
          <div className="feature-grid">
            {features.map(({ icon, tone, title, text }) => <article className="feature-card" key={title}>
              <IconTile icon={icon} tone={tone} /><h3>{title}</h3><p>{text}</p>
            </article>)}
          </div>
        </div>
      </section>
      <section className="public-container home-planning" aria-label="Family care and Care Fund">
        <article className="planning-card" id="family-care">
          <IconTile icon={HeartHandshake} />
          <h2>Care for the people close to you.</h2>
          <p>Give each dependant a separate health profile and invite a trusted caregiver to view or help manage their care.</p>
          <Link href={authLink("/sign-up", "/family")} className="text-link">Start organising family care <ArrowRight size={17} /></Link>
        </article>
        <article className="planning-card fund-card" id="care-fund">
          <IconTile icon={Wallet} tone="sand" />
          <h2>Care Fund</h2>
          <p>Set savings goals for upcoming visits and tests, then track what you’ve saved. Connect a Solana wallet to compare its value with your goals using CoinGecko prices.</p>
          <Link href={authLink("/sign-up", "/care-fund")} className="text-link">Explore Care Fund <ArrowRight size={17} /></Link>
        </article>
      </section>
    </main>
    <footer className="public-footer"><div className="public-container footer-inner">
      <Brand /><nav aria-label="About Atrial" className="wallet-controls"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link>
        <Link href="/contact">Contact</Link><Link href="/demo">Judge demo</Link></nav><Link href="/sign-in">Sign in <ArrowUpRight size={15} /></Link>
    </div></footer>
  </div>;
}
