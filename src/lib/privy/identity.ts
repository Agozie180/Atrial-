import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { isInternalAccountEmail } from "../auth-paths";
import { isWalletAddress } from "../portfolio";
import { defaultPersonalProfileName, email } from "../validation";

export const privyDid = /^did:privy:[A-Za-z0-9_-]{1,128}$/;
export const googleAvatarMetadataKey = "atrial_google_avatar_url";

export async function verifyPrivyAccessToken(token: string, appId: string, key: JWTVerifyGetKey) {
  try {
    const { payload } = await jwtVerify(token, key, {
      typ: "JWT",
      algorithms: ["ES256"],
      issuer: "privy.io",
      audience: appId,
      requiredClaims: ["sub", "iat", "exp", "sid"],
    });
    return typeof payload.sid === "string" && payload.sid && payload.sub && privyDid.test(payload.sub)
      ? payload.sub
      : null;
  } catch (error) {
    if (error instanceof errors.JWTExpired || error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTInvalid || error instanceof errors.JWSInvalid ||
        error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JOSEAlgNotAllowed ||
        error instanceof errors.JWKSNoMatchingKey) return null;
    throw error;
  }
}

const linkedAccount = z.object({
  type: z.string(),
  address: z.string().nullish(),
  email: z.string().nullish(),
  name: z.string().nullish(),
  username: z.string().nullish(),
  subject: z.string().nullish(),
  chain_type: z.string().nullish(),
  connector_type: z.string().nullish(),
  wallet_client_type: z.string().nullish(),
  wallet_index: z.number().int().nullish(),
  verified_at: z.number().nullish(),
  first_verified_at: z.number().nullish(),
  latest_verified_at: z.number().nullish(),
});

export const privyUser = z.object({
  id: z.string().regex(privyDid),
  is_guest: z.boolean().optional(),
  linked_accounts: z.array(linkedAccount),
});

type LinkedAccount = z.infer<typeof linkedAccount>;

function isVerified(account: LinkedAccount) {
  return (account.latest_verified_at ?? account.first_verified_at ?? account.verified_at ?? 0) > 0;
}

export function googleAvatarUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && /^lh\d+\.googleusercontent\.com$/.test(url.hostname) &&
    !url.username && !url.password && !url.port ? url.href : null;
}

function providerName(value?: string | null) {
  const name = value?.trim().slice(0, 80);
  return name && name !== defaultPersonalProfileName ? name : undefined;
}

const googleProfile = z.object({ sub: z.string(), name: z.string().nullish(), picture: z.string().nullish() });

export async function readGoogleProfile(accessToken: string, accounts: readonly LinkedAccount[]) {
  const subject = accounts.find((account) => account.type === "google_oauth" && account.subject && isVerified(account))?.subject;
  if (!subject) return undefined;
  try {
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + accessToken }, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return undefined;
    const profile = googleProfile.safeParse(await response.json());
    if (!profile.success || profile.data.sub !== subject) return undefined;
    return { name: providerName(profile.data.name), avatar: googleAvatarUrl(profile.data.picture) };
  } catch {
    return undefined;
  }
}

export function privyContact(accounts: z.infer<typeof privyUser>["linked_accounts"]) {
  const verified = accounts.filter(isVerified);
  const contacts = verified.flatMap((account) => {
    if (account.type !== "email" && account.type !== "google_oauth" && account.type !== "apple_oauth") return [];
    const address = email.safeParse(account.type === "email" ? account.address : account.email);
    if (!address.success || isInternalAccountEmail(address.data)) return [];
    return [{ email: address.data, direct: account.type === "email" }];
  });
  const profiles = verified.filter((account) =>
    account.type === "google_oauth" || account.type === "apple_oauth" || account.type === "twitter_oauth",
  );
  const directEmail = contacts.find((contact) => contact.direct)?.email;
  const wallet = verified.some((account) => account.type === "wallet" && account.chain_type === "solana" &&
    account.connector_type !== "embedded" && typeof account.address === "string" && isWalletAddress(account.address));
  return {
    directEmail,
    email: directEmail ?? contacts[0]?.email,
    name: profiles.map((profile) => providerName(profile.name) ??
      (profile.type === "twitter_oauth" ? providerName(profile.username) : undefined)).find(Boolean),
    canSignIn: contacts.length > 0 || profiles.some((profile) => Boolean(profile.subject)) || wallet,
  };
}
