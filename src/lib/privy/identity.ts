import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { isInternalAccountEmail } from "../auth-paths";
import { isWalletAddress } from "../portfolio";
import { email } from "../validation";

export const privyDid = /^did:privy:[A-Za-z0-9_-]{1,128}$/;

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

export function privyContact(accounts: z.infer<typeof privyUser>["linked_accounts"]) {
  const verified = accounts.filter((account) => (account.latest_verified_at ?? account.first_verified_at ?? account.verified_at ?? 0) > 0);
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
    name: profiles.map((profile) => profile.name?.trim().slice(0, 80)).find(Boolean),
    canSignIn: contacts.length > 0 || profiles.some((profile) => Boolean(profile.subject)) || wallet,
  };
}
