"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/lib/actions/auth";

export function SignOutButton({ closeWalletSession, next }: { closeWalletSession?: () => Promise<void>; next?: string }) {
  const [pending, startSignOut] = useTransition();
  const label = next ? "Use a different email" : "Sign out";
  return <button type="button" className={next ? "text-button" : "icon-button sign-out"} title={label} aria-label={label} disabled={pending}
    onClick={() => startSignOut(async () => {
      let endpoint: string | undefined;
      try {
        const registration = await navigator.serviceWorker?.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          endpoint = subscription.endpoint;
          await subscription.unsubscribe();
        }
      } catch {
        // A blocked push API should never prevent sign-out.
      }
      await closeWalletSession?.().catch(() => undefined);
      await signOut(endpoint, next);
    })}>{next ? label : <LogOut size={19} />}</button>;
}
