import "server-only";
import { supabaseConfig } from "@/lib/supabase/config";

export function privyAppId() {
  return process.env.PRIVY_APP_SECRET && process.env.SUPABASE_SERVICE_ROLE_KEY && supabaseConfig()
    ? process.env.NEXT_PUBLIC_PRIVY_APP_ID || process.env.PRIVY_APP_ID || null
    : null;
}
