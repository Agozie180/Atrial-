import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { privyContact, verifyPrivyAccessToken } from "../../src/lib/privy/identity";

describe("Privy account identity", () => {
  it("accepts verified login methods and prefers an email that was verified directly", () => {
    expect(privyContact([
      { type: "google_oauth", email: "Google@example.test", name: " Jane ", latest_verified_at: 100 },
      { type: "apple_oauth", email: "relay@example.test", first_verified_at: 101 },
      { type: "email", address: "Jane@example.test", latest_verified_at: 102 },
    ])).toEqual({
      email: "jane@example.test",
      addresses: ["google@example.test", "relay@example.test", "jane@example.test"],
      name: "Jane",
    });
  });

  it("ignores unverified, unsupported and missing addresses", () => {
    expect(privyContact([
      { type: "email", address: "unverified@example.test", latest_verified_at: null },
      { type: "discord_oauth", email: "other@example.test", latest_verified_at: 100 },
      { type: "apple_oauth", email: null, latest_verified_at: 101 },
      { type: "google_oauth", email: "invalid", latest_verified_at: 0 },
    ])).toEqual({ email: undefined, addresses: [], name: undefined });
  });

  it("verifies the signature, app, issuer, token lifetime and session claims", async () => {
    const { privateKey, publicKey } = await generateKeyPair("ES256");
    const jwks = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
    const appId = "atrial-test";
    const userId = "did:privy:local-test-user";
    const issue = (sub = userId, sid: string | undefined = "test-session", expiration = "1h", issuer = "privy.io") =>
      new SignJWT({ sid }).setProtectedHeader({ alg: "ES256", typ: "JWT" }).setIssuer(issuer)
        .setSubject(sub).setAudience(appId).setIssuedAt().setExpirationTime(expiration).sign(privateKey);
    const token = await issue();
    await expect(verifyPrivyAccessToken(token, appId, jwks)).resolves.toBe(userId);
    await expect(verifyPrivyAccessToken(token, "different-app", jwks)).resolves.toBeNull();
    await expect(verifyPrivyAccessToken(await issue("unexpected-user"), appId, jwks)).resolves.toBeNull();
    await expect(verifyPrivyAccessToken(await issue(userId, ""), appId, jwks)).resolves.toBeNull();
    await expect(verifyPrivyAccessToken(await issue(userId, "test-session", "1m ago"), appId, jwks)).resolves.toBeNull();
    await expect(verifyPrivyAccessToken(await issue(userId, "test-session", "1h", "other.example"), appId, jwks)).resolves.toBeNull();
    const wrongKey = await generateKeyPair("ES256");
    await expect(verifyPrivyAccessToken(token, appId, createLocalJWKSet({
      keys: [await exportJWK(wrongKey.publicKey)],
    }))).resolves.toBeNull();
  });
});
