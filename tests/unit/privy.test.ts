import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import { googleAvatarUrl, privyContact, readGoogleProfile, verifyPrivyAccessToken } from "../../src/lib/privy/identity";
import { activeSolanaAddress, primaryEmbeddedSolanaAddress, verifiedSolanaAddress } from "../../src/lib/privy/wallet";

describe("Privy account identity", () => {
  it("accepts verified login methods and prefers an email that was verified directly", () => {
    expect(privyContact([
      { type: "google_oauth", email: "Google@example.test", name: " Jane ", latest_verified_at: 100 },
      { type: "apple_oauth", email: "relay@example.test", first_verified_at: 101 },
      { type: "email", address: "Jane@example.test", latest_verified_at: 102 },
    ])).toEqual({
      email: "jane@example.test",
      directEmail: "jane@example.test",
      name: "Jane",
      canSignIn: true,
    });
  });

  it("ignores unverified, unsupported and missing addresses", () => {
    expect(privyContact([
      { type: "email", address: "unverified@example.test", latest_verified_at: null },
      { type: "discord_oauth", email: "other@example.test", latest_verified_at: 100 },
      { type: "apple_oauth", email: null, latest_verified_at: 101 },
      { type: "google_oauth", email: "invalid", latest_verified_at: 0 },
    ])).toEqual({ email: undefined, directEmail: undefined, name: undefined, canSignIn: false });
  });

  it("accepts verified X and external Solana identities without assigning a contact email", () => {
    const x = { type: "twitter_oauth", subject: "test-account", latest_verified_at: 100 };
    const wallet = { type: "wallet", chain_type: "solana", connector_type: "injected",
      address: "11111111111111111111111111111111", latest_verified_at: 100 };
    for (const account of [x, wallet]) {
      expect(privyContact([account])).toMatchObject({ canSignIn: true, email: undefined, directEmail: undefined });
    }
    expect(privyContact([{ ...wallet, chain_type: "ethereum" }]).canSignIn).toBe(false);
    expect(privyContact([{ ...wallet, connector_type: "embedded" }]).canSignIn).toBe(false);
    expect(privyContact([{ ...wallet, latest_verified_at: null }]).canSignIn).toBe(false);
    expect(privyContact([{ type: "email", address: "reserved@accounts.atrial.invalid", verified_at: 100 }]).canSignIn).toBe(false);
    expect(privyContact([{ ...x, username: "ada_example" }]).name).toBe("ada_example");
    expect(privyContact([{ ...x, username: "ada_example", name: "Ada Example" }]).name).toBe("Ada Example");
    expect(privyContact([{ ...x, verified_at: 0, latest_verified_at: 0, username: "ada_example" }]).name).toBeUndefined();
  });

  it("uses Google’s name and photo only for the same verified Google identity", async () => {
    const profile = { type: "google_oauth", subject: "verified-google-subject", verified_at: 100 };
    const picture = "https://lh3.googleusercontent.com/a/profile-photo";
    const request = vi.spyOn(globalThis, "fetch");
    try {
      await expect(readGoogleProfile("test-token", [{ ...profile, verified_at: 0 }])).resolves.toBeUndefined();
      expect(request).not.toHaveBeenCalled();

      request.mockResolvedValueOnce(Response.json({ sub: profile.subject, name: " Ada Example ", picture }));
      await expect(readGoogleProfile("test-token", [profile])).resolves.toEqual({ name: "Ada Example", avatar: picture });
      expect(request).toHaveBeenCalledWith("https://openidconnect.googleapis.com/v1/userinfo", expect.objectContaining({
        headers: { Authorization: "Bearer test-token" }, redirect: "error",
      }));

      request.mockResolvedValueOnce(Response.json({ sub: "different-google-subject", name: "Another name", picture }));
      await expect(readGoogleProfile("test-token", [profile])).resolves.toBeUndefined();
      request.mockResolvedValueOnce(Response.json({ sub: profile.subject, name: "Ada Example" }));
      await expect(readGoogleProfile("test-token", [profile])).resolves.toEqual({ name: "Ada Example", avatar: null });
      request.mockResolvedValueOnce(new Response(null, { status: 401 }));
      await expect(readGoogleProfile("test-token", [profile])).resolves.toBeUndefined();
      expect(googleAvatarUrl("https://lh3.googleusercontent.com.example.test/photo")).toBeNull();
    } finally {
      request.mockRestore();
    }
  });

  it("recognizes the primary Privy Solana wallet without choosing an external or ambiguous address", () => {
    const wallet = { type: "wallet", chainType: "solana", connectorType: "embedded", walletClientType: "privy",
      walletIndex: 0, address: "So11111111111111111111111111111111111111112" };
    const second = { ...wallet, address: "Vote111111111111111111111111111111111111111" };
    const external = { ...second, connectorType: "injected", walletClientType: "phantom" };
    expect(primaryEmbeddedSolanaAddress([external, wallet])).toBe(wallet.address);
    expect(primaryEmbeddedSolanaAddress([{ ...wallet, walletIndex: null, walletClientType: "privy-v2" }])).toBe(wallet.address);
    expect(primaryEmbeddedSolanaAddress([{ ...wallet, walletIndex: null }, wallet])).toBe(wallet.address);
    expect(primaryEmbeddedSolanaAddress([wallet, second])).toBeNull();
    expect(primaryEmbeddedSolanaAddress([external, { ...wallet, walletIndex: 1 }])).toBeNull();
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

describe("active Solana wallet", () => {
  const embedded = { type: "wallet", chainType: "solana", connectorType: "embedded", walletClientType: "privy",
    address: "So11111111111111111111111111111111111111112" };
  const external = { type: "wallet", chainType: "solana", connectorType: "injected", walletClientType: "phantom",
    address: "Vote111111111111111111111111111111111111111", verifiedAt: 100 };
  const second = { ...external, address: "11111111111111111111111111111111" };

  it("uses the connected external wallet even when Privy also created an empty embedded wallet", () => {
    expect(activeSolanaAddress([embedded, external], [embedded.address, external.address])).toBe(external.address);
    expect(activeSolanaAddress([embedded, external], [])).toBe(external.address);
  });

  it("uses the embedded wallet for an account without an external wallet", () => {
    expect(activeSolanaAddress([embedded], [])).toBe(embedded.address);
    expect(activeSolanaAddress([embedded], [external.address])).toBe(embedded.address);
    expect(activeSolanaAddress([], [external.address])).toBeNull();
  });

  it("follows the single connected linked account and rejects ambiguous connections", () => {
    expect(activeSolanaAddress([embedded, external, second], [second.address])).toBe(second.address);
    expect(activeSolanaAddress([embedded, external, second], [external.address, second.address])).toBeNull();
    expect(activeSolanaAddress([embedded, external, second], [])).toBeNull();
  });

  it("authorizes only a verified linked external address or the primary embedded address", () => {
    expect(verifiedSolanaAddress([embedded, external], external.address)).toBe(external.address);
    expect(verifiedSolanaAddress([embedded, external], embedded.address)).toBe(embedded.address);
    expect(verifiedSolanaAddress([embedded, external], second.address)).toBeNull();
    expect(verifiedSolanaAddress([{ ...external, verifiedAt: null }], external.address)).toBeNull();
    expect(verifiedSolanaAddress([{ ...external, chainType: "ethereum" }], external.address)).toBeNull();
    expect(verifiedSolanaAddress([embedded, external], "invalid")).toBeNull();
  });
});
