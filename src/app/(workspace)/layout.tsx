import type { Metadata } from "next";
import { AppNavigation } from "@/components/app-navigation";
import { AtrialWalletProvider } from "@/components/atrial-wallet-provider";
import { AtrialPrivyProvider } from "@/components/privy-provider";
import { PrivySignOut } from "@/components/privy-sign-out";
import { SignOutButton } from "@/components/sign-out-button";
import { privyAppId } from "@/lib/privy/config";
import { googleAvatarMetadataKey, googleAvatarUrl } from "@/lib/privy/identity";
import { linkedPrivyAccount, workspace } from "@/lib/session";

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const appId = privyAppId();
  const [{ active, profiles, personal, unread, user }, account] = await Promise.all([
    workspace(), appId ? linkedPrivyAccount() : null,
  ]);
  const linkedId = account?.data?.privy_user_id;
  const shell = <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <AppNavigation key={active.id} active={{ id: active.id, kind: active.kind, name: active.name }}
      profiles={profiles.map(({ id, kind, name }) => ({ id, kind, name }))} personalName={personal.name} unread={unread}
      avatarUrl={googleAvatarUrl(user.app_metadata[googleAvatarMetadataKey])}
      signOutControl={appId ? <PrivySignOut /> : <SignOutButton />} />
    <main className="app-main" id="main-content" tabIndex={-1}><div className="app-container">{children}</div></main>
  </div>;
  return appId ? <AtrialPrivyProvider appId={appId}>
    <AtrialWalletProvider key={linkedId} linkedId={linkedId}>{shell}</AtrialWalletProvider>
  </AtrialPrivyProvider> : shell;
}
