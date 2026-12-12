import "server-only";
import { createHash } from "node:crypto";
import { createRemoteJWKSet } from "jose";
import { createClient, type User } from "@supabase/supabase-js";
import { internalAccountDomain, isInternalAccountEmail } from "@/lib/auth-paths";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "@/lib/supabase/config";
import { createServiceClient, createSupabase } from "@/lib/supabase/server";
import { defaultPersonalProfileName } from "@/lib/validation";
import { privyAppId } from "./config";
import { googleAvatarMetadataKey, privyContact, privyUser, readGoogleProfile, verifyPrivyAccessToken } from "./identity";
import { verifiedSolanaAddress } from "./wallet";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;
type Supabase = NonNullable<Awaited<ReturnType<typeof createSupabase>>>;
type Exchange = { intent: "sign-in" | "link" | "sync-email"; timeZone: string; googleAccessToken?: string };
type ProviderProfile = { name?: string; avatar?: string | null };

const invalidSession = { status: 401, error: "Your Privy session expired. Sign in again." };
const unavailable = { status: 503, error: "Privy sign-in is temporarily unavailable. Try again shortly." };
const conflict = { status: 409, error: "This Privy account can’t be used with the Atrial account that’s signed in." };
const existingAccount = {
  status: 409,
  error: "An Atrial account already uses this email. Sign in with its original Privy method or verify the address using Continue with Email.",
};
const success = { status: 200 };
const privyApi = "https://api.privy.io";
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

async function readPrivyUser(appId: string, appSecret: string, userId: string, timeout = 8_000) {
  const response = await fetch(privyApi + "/v1/users/" + encodeURIComponent(userId), {
    headers: { Authorization: "Basic " + Buffer.from(appId + ":" + appSecret).toString("base64"), "privy-app-id": appId },
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) return null;
  const result = privyUser.safeParse(await response.json());
  return result.success && result.data.id === userId && !result.data.is_guest ? result.data : null;
}

export async function verifiedActiveWallet(supabase: Supabase, userId: string, address: string) {
  const appId = privyAppId();
  const secret = process.env.PRIVY_APP_SECRET;
  if (!appId || !secret) return null;
  const link = await supabase.from("privy_accounts").select("privy_user_id").eq("user_id", userId).maybeSingle();
  if (link.error) throw new Error("Privy link unavailable");
  if (!link.data) return null;
  const user = await readPrivyUser(appId, secret, link.data.privy_user_id);
  if (!user) throw new Error("Privy identity unavailable");
  return verifiedSolanaAddress(user.linked_accounts.map((account) => ({
    type: account.type, address: account.address, chainType: account.chain_type, connectorType: account.connector_type,
    walletClientType: account.wallet_client_type, walletIndex: account.wallet_index,
    verifiedAt: account.latest_verified_at ?? account.first_verified_at ?? account.verified_at,
  })), address);
}

async function findAccount(service: ServiceClient, privyUserId: string) {
  return service.from("privy_accounts").select("user_id").eq("privy_user_id", privyUserId).maybeSingle();
}

async function hasDefaultProfileName(service: ServiceClient, userId: string) {
  const result = await service.from("care_profiles").select("id").eq("owner_id", userId).eq("kind", "self")
    .eq("name", defaultPersonalProfileName).abortSignal(AbortSignal.timeout(2_500)).maybeSingle();
  return Boolean(result.data);
}

async function fillProfileName(service: ServiceClient, userId: string, name?: string) {
  if (!name) return;
  await service.from("care_profiles").update({ name }).eq("owner_id", userId).eq("kind", "self")
    .eq("name", defaultPersonalProfileName).abortSignal(AbortSignal.timeout(2_500));
}

async function startSession(service: ServiceClient, supabase: Supabase, userId: string, profile: ProviderProfile) {
  const config = supabaseConfig();
  const account = await service.auth.admin.getUserById(userId);
  if (!config || account.error || !account.data.user?.email_confirmed_at || !account.data.user.email) return unavailable;

  const { name, avatar } = profile;
  await Promise.all([
    fillProfileName(service, userId, name),
    avatar !== undefined && (account.data.user.app_metadata[googleAvatarMetadataKey] ?? null) !== avatar
      ? service.auth.admin.updateUserById(userId, { app_metadata: { [googleAvatarMetadataKey]: avatar } }).catch(() => null)
      : null,
  ]);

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
  const subjectHash = createHash("sha256").update(privyUserId).digest("hex");
  const allowance = await service.rpc("allow_privy_exchange", { identity_hash: subjectHash });
  if (allowance.error) return unavailable;
  if (!allowance.data) return { status: 429, error: "Too many sign-in attempts. Wait a minute and try again." };
  const linked = await findAccount(service, privyUserId);
  if (linked.error) return unavailable;

  if (input.intent !== "sign-in" && !current) {
    return { status: 401, error: "Sign in to Atrial to change your account details." };
  }
  if (current && linked.data && current.id !== linked.data.user_id) return conflict;
  if (input.intent === "sync-email" && !linked.data) return conflict;
  const linkedSignIn = input.intent !== "sync-email" ? linked.data : null;
  const googleToken = input.intent === "sign-in" ? input.googleAccessToken : undefined;
  if (current && input.intent === "sign-in" && !linkedSignIn) return conflict;

  const user = !linkedSignIn || googleToken || await hasDefaultProfileName(service, linkedSignIn.user_id)
    ? await readPrivyUser(appId, appSecret, privyUserId, linkedSignIn ? 3_500 : undefined).catch(() => null)
    : null;
  const google = user && googleToken ? await readGoogleProfile(googleToken, user.linked_accounts) : undefined;
  const contact = user ? privyContact(user.linked_accounts) : null;
  const profile = { name: contact?.name ?? google?.name, avatar: google?.avatar };
  if (linkedSignIn) {
    if (!current) return startSession(service, supabase, linkedSignIn.user_id, profile);
    await fillProfileName(service, current.id, profile.name);
    return success;
  }
  if (!contact) return unavailable;
  if (!contact.canSignIn) {
    return { status: 422, error: "Choose an enabled Privy sign-in method or connect a Solana wallet." };
  }

  if (current && input.intent === "sync-email") {
    if (!isInternalAccountEmail(current.email)) return success;
    if (!contact.directEmail) return { status: 422, error: "Verify your email through Privy first." };
    const update = await service.auth.admin.updateUserById(current.id, { email: contact.directEmail, email_confirm: true });
    if (update.error?.code === "email_exists" || update.error?.code === "user_already_exists") {
      return { status: 409, error: "This email belongs to another Atrial account." };
    }
    return update.error ? unavailable : success;
  }

  if (current) {
    if (!current.email_confirmed_at || !contact.directEmail || contact.directEmail !== current.email?.toLowerCase()) {
      return { status: 409, error: "Use the Privy email code to verify the address on this Atrial account." };
    }
    const inserted = await service.from("privy_accounts").insert({ user_id: current.id, privy_user_id: privyUserId });
    if (inserted.error) {
      if (inserted.error.code !== "23505") return unavailable;
      const latest = await findAccount(service, privyUserId);
      if (latest.error) return unavailable;
      if (latest.data?.user_id !== current.id) return conflict;
    }
    await fillProfileName(service, current.id, profile.name);
    return success;
  }
  if (contact.directEmail) {
    const claimed = await service.rpc("claim_privy_email", { email_address: contact.directEmail, privy_id: privyUserId });
    if (claimed.error) return unavailable;
    if (claimed.data) return startSession(service, supabase, claimed.data, profile);
  }

  const accountEmail = contact.email ?? subjectHash.slice(0, 48) +
    "@" + internalAccountDomain;
  const created = await service.auth.admin.createUser({
    email: accountEmail,
    email_confirm: true,
    app_metadata: { atrial_privy_user_id: privyUserId },
    user_metadata: { display_name: profile.name, time_zone: input.timeZone },
  });
  // A concurrent request may have registered this DID while createUser was in flight.
  const registered = await findAccount(service, privyUserId);
  if (registered.error) return unavailable;
  if (registered.data) return startSession(service, supabase, registered.data.user_id, profile);
  if (created.error?.code === "email_exists" || created.error?.code === "user_already_exists") return existingAccount;
  return unavailable;
}
