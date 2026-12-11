import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { GetStarted } from "@/components/get-started";
import { PublicAuth } from "@/components/public-auth";
import type { QueryPage } from "@/components/ui";
import { safeNext } from "@/lib/auth-paths";
import { session } from "@/lib/session";

export const metadata: Metadata = { title: "Get started" };

export default async function SignIn({ searchParams }: QueryPage) {
  const query = await searchParams;
  const next = safeNext(query.next);
  if (await session()) redirect(next);
  const invited = next.startsWith("/invite/");
  return <PublicAuth next={next} query={query}>
    <AuthScreen title={invited ? "Accept your caregiver invitation." : "Welcome to Atrial."}
      description={invited ? "Continue with the email address the profile owner invited." : "Access your private care workspace."}>
      <div className="auth-options">
        <GetStarted />
        <Link href="/demo" className="text-link small">Try the judge demo</Link>
      </div>
    </AuthScreen>
  </PublicAuth>;
}
