import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { ActionForm } from "@/components/action-form";
import { InputField } from "@/components/form-fields";
import { PrivyAuthOption } from "@/components/privy-auth-option";
import type { QueryPage } from "@/components/ui";
import { signIn } from "@/lib/actions/auth";
import { authLink, safeNext } from "@/lib/auth-paths";
import { session } from "@/lib/session";
import { supabaseConfig } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: QueryPage) {
  const next = safeNext((await searchParams).next);
  if (await session()) redirect(next);
  const enabled = Boolean(supabaseConfig());
  return <AuthScreen title="Welcome back." description="Sign in to your private care workspace.">
    {!enabled && <p role="status" className="form-message error-message">Authentication needs to be configured. See the project README to connect Supabase.</p>}
    <ActionForm action={signIn} className="stack-form" submit={enabled ? "Sign in" : undefined}>
      <input type="hidden" name="next" value={next} />
      <InputField name="email" label="Email address" type="email" autoComplete="email" maxLength={254} required />
      <InputField name="password" label="Password" type="password" autoComplete="current-password" maxLength={72} required />
      <Link className="text-link" href="/forgot-password">Forgot password?</Link>
    </ActionForm>
    <PrivyAuthOption next={next} />
    <p className="auth-switch">New to Atrial? <Link href={authLink("/sign-up", next)}>Create an account</Link></p>
  </AuthScreen>;
}
