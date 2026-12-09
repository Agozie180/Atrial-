import { AtrialPrivyProvider } from "@/components/privy-provider";
import { privyAppId } from "@/lib/privy/config";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const appId = privyAppId();
  return appId ? <AtrialPrivyProvider appId={appId}>{children}</AtrialPrivyProvider> : children;
}
