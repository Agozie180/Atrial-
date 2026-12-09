"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/lib/actions/auth";

export function SignOutButton({ closeWalletSession }: { closeWalletSession?: () => Promise<void> }) {
  const [pending, startSignOut] = useTransition();
  return <button type="button" className="icon-button sign-out" title="Sign out" aria-label="Sign out" disabled={pending}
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
      await signOut(endpoint);
    })}><LogOut size={19} /></button>;
}
