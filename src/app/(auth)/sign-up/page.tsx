import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { PrivyAuthOption } from "@/components/privy-auth-option";
import type { QueryPage } from "@/components/ui";
import { authLink, safeNext } from "@/lib/auth-paths";
import { session } from "@/lib/session";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUp({ searchParams }: QueryPage) {
  const next = safeNext((await searchParams).next);
  if (await session()) redirect(next);
  return <AuthScreen title="Make care feel simpler." description="Create an account to organise your healthcare.">
    <PrivyAuthOption next={next} />
    <p className="auth-switch">Already have an account? <Link href={authLink("/sign-in", next)}>Sign in</Link></p>
  </AuthScreen>;
}
