import type { Metadata } from "next";
import Link from "next/link";
import { AuthScreen } from "@/components/auth-screen";
import { ActionForm } from "@/components/action-form";
import { InputField } from "@/components/form-fields";
import { requestReset } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPassword() {
  return <AuthScreen title="Reset your password." description="Enter the email address you use for Atrial.">
    <ActionForm action={requestReset} className="stack-form" submit="Send reset link">
      <InputField name="email" label="Email address" type="email" autoComplete="email" maxLength={254} required />
    </ActionForm>
    <p className="auth-switch"><Link href="/sign-in">Back to sign in</Link></p>
  </AuthScreen>;
}
