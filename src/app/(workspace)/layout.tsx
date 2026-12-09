import type { Metadata } from "next";
import { AppNavigation } from "@/components/app-navigation";
import { workspace } from "@/lib/session";

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { active, profiles, personal, unread } = await workspace();
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <AppNavigation key={active.id} active={{ id: active.id, kind: active.kind, name: active.name }}
      profiles={profiles.map(({ id, kind, name }) => ({ id, kind, name }))} personalName={personal.name} unread={unread} />
    <main className="app-main" id="main-content" tabIndex={-1}><div className="app-container">{children}</div></main>
  </div>;
}
