import type { Metadata } from "next";
import Link from "next/link";
import { AuthScreen } from "@/components/auth-screen";
import { ActionForm } from "@/components/action-form";
import type { QueryPage } from "@/components/ui";
import { confirmEmail } from "@/lib/actions/auth";
import { safeNext } from "@/lib/auth-paths";

export const metadata: Metadata = { title: "Confirm email", robots: { index: false, follow: false } };

export default async function Confirm({ searchParams }: QueryPage) {
  const query = await searchParams;
  const type = typeof query.code === "string" ? "code" : query.type;
  const token = type === "code" ? query.code : query.token_hash;
  const hasToken = typeof token === "string" && token.length >= 12 && token.length <= 512 &&
    (type === "email" || type === "recovery" || type === "code");
  return <AuthScreen title={type === "recovery" ? "Continue to reset." : "Confirm your email."}
    description={hasToken ? "Continue to securely complete this request." : "Open the link from your Atrial email to continue."}>
    {hasToken && <ActionForm action={confirmEmail} className="stack-form" submit="Continue">
      <input name="token" type="hidden" value={token} /><input name="type" type="hidden" value={type} />
      <input name="next" type="hidden" value={safeNext(query.next)} />
    </ActionForm>}
    <p className="auth-switch"><Link href={type === "recovery" ? "/forgot-password" : "/sign-in"}>
      {type === "recovery" ? "Request another reset link" : "Back to sign in"}
    </Link></p>
  </AuthScreen>;
}
