import "server-only";
import { createRemoteJWKSet } from "jose";
import { createClient, type User } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "@/lib/supabase/config";
import { createServiceClient, createSupabase } from "@/lib/supabase/server";
import { email } from "@/lib/validation";
import { privyAppId } from "./config";
import { privyContact, privyUser, verifyPrivyAccessToken } from "./identity";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;
type Supabase = NonNullable<Awaited<ReturnType<typeof createSupabase>>>;
type Exchange = { intent: "sign-in" | "link"; timeZone: string };

const invalidSession = { status: 401, error: "Your Privy session expired. Sign in again." };
const unavailable = { status: 503, error: "Privy sign-in is temporarily unavailable. Try again shortly." };
const conflict = { status: 409, error: "This Privy account can’t be used with the Atrial account that’s signed in." };
const existingAccount = {
  status: 409,
  error: "An Atrial account already uses this email. Sign in with your original method. You can link Privy to a password account in Settings.",
};
const success = { status: 200 };
const privyApi = "https://api.privy.io";
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

async function readPrivyUser(appId: string, appSecret: string, userId: string) {
  const response = await fetch(privyApi + "/v1/users/" + encodeURIComponent(userId), {
    headers: { Authorization: "Basic " + Buffer.from(appId + ":" + appSecret).toString("base64"), "privy-app-id": appId },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const result = privyUser.safeParse(await response.json());
  return result.success && result.data.id === userId && !result.data.is_guest ? result.data : null;
}

async function findAccount(service: ServiceClient, privyUserId: string) {
  return service.from("privy_accounts").select("user_id").eq("privy_user_id", privyUserId).maybeSingle();
}

async function startSession(service: ServiceClient, supabase: Supabase, userId: string) {
  const config = supabaseConfig();
  const account = await service.auth.admin.getUserById(userId);
  if (!config || account.error || !account.data.user?.email_confirmed_at || !account.data.user.email) return unavailable;

  const link = await service.auth.admin.generateLink({ type: "magiclink", email: account.data.user.email });
  if (link.error || link.data.user.id !== userId) return unavailable;

  // Verify the one-time link without writing cookies. Only the mapped UUID may
  // receive a session, even if the email was changed during the exchange.
  const verifier = createClient<Database>(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const verified = await verifier.auth.verifyOtp({ type: "email", token_hash: link.data.properties.hashed_token });
  if (verified.error || verified.data.user?.id !== userId || !verified.data.session) return unavailable;
  const { access_token, refresh_token } = verified.data.session;
  const result = await supabase.auth.setSession({ access_token, refresh_token });
  return result.error ? unavailable : success;
}

export async function exchangePrivySession(
  token: string, input: Exchange, supabase: Supabase, current: User | null,
): Promise<{ status: number; error?: string }> {
  const appId = privyAppId();
  const appSecret = process.env.PRIVY_APP_SECRET;
  const service = createServiceClient();
  if (!appId || !appSecret || !service) return unavailable;
  jwks ??= createRemoteJWKSet(new URL("/v1/apps/" + encodeURIComponent(appId) + "/jwks.json", privyApi), {
    timeoutDuration: 8000,
    headers: { "privy-app-id": appId },
  });
  const privyUserId = await verifyPrivyAccessToken(token, appId, jwks);
  if (!privyUserId) return invalidSession;
  const linked = await findAccount(service, privyUserId);
  if (linked.error) return unavailable;

  if (input.intent === "link" && !current) {
    return { status: 401, error: "Sign in to Atrial before linking Privy." };
  }
  if (linked.data) {
    if (current) return current.id === linked.data.user_id ? success : conflict;
    return startSession(service, supabase, linked.data.user_id);
  }
  if (current && input.intent !== "link") return conflict;

  const user = await readPrivyUser(appId, appSecret, privyUserId);
  if (!user) return unavailable;
  const contact = privyContact(user.linked_accounts);
  if (!contact.email) {
    return { status: 422, error: "Use a verified email address, Google account, or Apple account to continue." };
  }

  if (current) {
    const address = email.safeParse(current.email);
    if (!current.email_confirmed_at || !address.success || !contact.addresses.includes(address.data)) {
      return { status: 409, error: "Link a Privy sign-in that uses your verified Atrial email address." };
    }
    const result = await service.from("privy_accounts").insert({ user_id: current.id, privy_user_id: privyUserId });
    if (!result.error) return success;
    if (result.error.code !== "23505") return unavailable;
    const latest = await findAccount(service, privyUserId);
    if (latest.error) return unavailable;
    return latest.data?.user_id === current.id ? success : conflict;
  }

  const created = await service.auth.admin.createUser({
    email: contact.email,
    email_confirm: true,
    app_metadata: { atrial_privy_user_id: privyUserId },
    user_metadata: { display_name: contact.name, time_zone: input.timeZone },
  });
  // A concurrent request may have registered this DID while createUser was in flight.
  const registered = await findAccount(service, privyUserId);
  if (registered.error) return unavailable;
  if (registered.data) return startSession(service, supabase, registered.data.user_id);
  if (created.error?.code === "email_exists" || created.error?.code === "user_already_exists") return existingAccount;
  return unavailable;
}
