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
  return <AuthScreen title="Welcome back." description="Sign in to your private care workspace.">
    <PrivyAuthOption next={next} />
    <p className="auth-switch">New to Atrial? <Link href={authLink("/sign-up", next)}>Create an account</Link></p>
  </AuthScreen>;
}
