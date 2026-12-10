import Link from "next/link";
import { Brand } from "@/components/ui";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return <div className="public-site">
    <header className="public-header"><div className="public-container public-nav"><Brand />
      <nav aria-label="Information" className="wallet-controls"><Link className="text-link" href="/privacy">Privacy</Link>
        <Link className="text-link" href="/terms">Terms</Link><Link className="text-link" href="/contact">Contact</Link></nav>
    </div></header>
    <main className="public-container legal-page section-stack">{children}</main>
  </div>;
}
