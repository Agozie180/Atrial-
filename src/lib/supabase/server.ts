import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { activeProfileCookie } from "@/lib/auth-paths";
import { supabaseConfig } from "./config";

export async function createSupabase() {
  const config = supabaseConfig();
  if (!config) return null;
  const cookieStore = await cookies();
  return createServerClient<Database>(config.url, config.key, {
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values) => {
        try {
          values.forEach(({ name, value, options }) => cookieStore.set(name, value, {
            ...options, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
          }));
        } catch {
          // Server Components cannot set cookies. The proxy handles session refresh.
        }
      },
    },
  });
}

export function createServiceClient() {
  const config = supabaseConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) return null;
  return createClient<Database>(config.url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function clearSessionCookies() {
  const store = await cookies();
  store.delete(activeProfileCookie);
  for (const { name } of store.getAll()) {
    if (/^sb-.*-auth-token(?:\.\d+)?$/.test(name)) store.delete(name);
  }
}
