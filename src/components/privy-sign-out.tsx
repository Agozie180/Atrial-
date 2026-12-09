"use client";

import { usePrivy } from "@privy-io/react-auth";
import { SignOutButton } from "./sign-out-button";

export function PrivySignOut() {
  const { logout } = usePrivy();
  return <SignOutButton closeWalletSession={logout} />;
}
