import type { Metadata } from "next";
import { AuthScreen } from "@/components/auth-screen";
import { ActionForm } from "@/components/action-form";
import { InputField } from "@/components/form-fields";
import { updatePassword } from "@/lib/actions/auth";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "New password" };

export default async function ResetPassword() {
  await requireSession("/reset-password");
  return <AuthScreen title="Choose a new password." description="Enter a password of at least 10 characters.">
    <ActionForm action={updatePassword} className="stack-form" submit="Update password">
      <InputField name="password" label="New password" type="password" minLength={10} maxLength={72} autoComplete="new-password" required />
    </ActionForm>
  </AuthScreen>;
}
