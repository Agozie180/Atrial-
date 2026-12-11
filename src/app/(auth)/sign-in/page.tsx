import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { PrivyAuthOption } from "@/components/privy-auth-option";
import type { QueryPage } from "@/components/ui";
import { authLink, safeNext } from "@/lib/auth-paths";
import { session } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: QueryPage) {
  const next = safeNext((await searchParams).next);
  if (await session()) redirect(next);
  const invited = next.startsWith("/invite/");
  return <AuthScreen title={invited ? "Sign in to accept your invitation." : "Welcome back."}
    description={invited ? "Use the email address the profile owner invited." : "Sign in to your private care workspace."}>
    <PrivyAuthOption next={next} intent="sign-in" />
    <p className="auth-switch">New to Atrial? <Link href={authLink("/sign-up", next)}>Create an account</Link></p>
  </AuthScreen>;
}
