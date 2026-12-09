import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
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
  first_verified_at: z.number().nullish(),
  latest_verified_at: z.number().nullish(),
});

export const privyUser = z.object({
  id: z.string().regex(privyDid),
  is_guest: z.boolean().optional(),
  linked_accounts: z.array(linkedAccount),
});

export function privyContact(accounts: z.infer<typeof privyUser>["linked_accounts"]) {
  const contacts = accounts.flatMap((account) => {
    if ((account.latest_verified_at ?? account.first_verified_at ?? 0) <= 0) return [];
    if (account.type !== "email" && account.type !== "google_oauth" && account.type !== "apple_oauth") return [];
    const address = email.safeParse(account.type === "email" ? account.address : account.email);
    if (!address.success) return [];
    return [{ email: address.data, direct: account.type === "email",
      name: account.type === "google_oauth" ? account.name?.trim().slice(0, 80) : undefined }];
  });
  return {
    addresses: contacts.map((contact) => contact.email),
    email: (contacts.find((contact) => contact.direct) ?? contacts[0])?.email,
    name: contacts.find((contact) => contact.name)?.name,
  };
}
