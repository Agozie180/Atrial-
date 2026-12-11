import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

function loopbackOrigin(value: string) {
  if (!URL.canParse(value)) return null;
  const { protocol, hostname, origin } = new URL(value);
  return protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname) ? origin : null;
}

export function localEmailOrigin() {
  if (process.env.NODE_ENV !== "development") return null;
  const config = supabaseConfig();
  if (!config || !loopbackOrigin(config.url)) return null;
  return loopbackOrigin(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
}

export function localEmailInbox() {
  return localEmailOrigin() && loopbackOrigin(process.env.ATRIAL_LOCAL_INBOX_URL || "http://localhost:54324");
}

export function fetchSupabase(input: RequestInfo | URL, init?: RequestInit) {
  const options = { ...init, cache: "no-store" as const };
  const url = new URL(input instanceof Request ? input.url : input);
  if (!url.pathname.includes("/auth/v1/")) return fetch(input, options);

  const timeout = AbortSignal.timeout(7_000);
  return fetch(input, {
    ...options,
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
}

export function authUnavailable(error: AuthError | null) {
  return isAuthRetryableFetchError(error) || (error?.status ?? 0) >= 500;
}
