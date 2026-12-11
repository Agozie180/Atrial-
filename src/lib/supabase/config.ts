import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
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
