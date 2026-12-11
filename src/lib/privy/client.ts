import { getAccessToken } from "@privy-io/react-auth";

export async function exchangePrivyAccount(intent: "sign-in" | "link" | "sync-email", googleAccessToken?: string) {
  const token = await getAccessToken();
  if (!token) throw new Error("Your Privy session expired. Sign in again.");
  const response = await fetch("/api/auth/privy", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ intent, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, googleAccessToken }),
    cache: "no-store",
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === "string" ? result.error : "Couldn’t finish this request. Try again shortly.");
  }
}
