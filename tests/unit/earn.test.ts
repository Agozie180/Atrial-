import { describe, expect, it, vi } from "vitest";
import { AccountLayout, ACCOUNT_SIZE, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { assetInfo, earnAssets, earnFlags, earningsFor, EarnResponseError, rawAmount, receiptMints, recentApy, submitEarnApproval,
  transactionState, type EarnRate, type EarnReview, type EarnTransport } from "../../src/lib/earn";
import { externalRecipient, mainnetRpc, prepareOnChain, validSignedTransaction } from "../../src/lib/earn-chain";
import { assets, freshPrice, valueHoldings } from "../../src/lib/portfolio";

vi.mock("server-only", () => ({}));

function tokenAccount(mint: PublicKey, owner: PublicKey, amount: bigint) {
  const data = Buffer.alloc(ACCOUNT_SIZE);
  AccountLayout.encode({ mint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n,
    delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, data);
  return { data, owner: TOKEN_PROGRAM_ID, executable: false, lamports: 2_039_280, rentEpoch: 0 };
}

describe("Care Fund Earn", () => {
  it("validates token precision and maximum Solana amount without floating point", () => {
    expect(rawAmount("1.000001", 6)).toBe(1000001n);
    expect(rawAmount("0.000000001", 9)).toBe(1n);
    for (const value of ["1e3", "-1", "0", "1.0000001", "18446744073709.551616"]) expect(rawAmount(value, 6)).toBeNull();
  });

  it("withholds stale, absent and future-dated current quotes, while keeping holdings visible", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const rate: EarnRate = { variableApy: 0, includesRewards: false, checkedAt: new Date(now - 120_000).toISOString() };
    expect(recentApy(rate, now)).toEqual(rate);
    expect(recentApy(rate, now + 360_000)).toBeNull();
    expect(recentApy(rate, now - 360_000)).toBeNull();
    expect(recentApy(null, now)).toBeNull();
    const market = { name: "Solana", price: 60, change24h: null, marketCap: null, updatedAt: "2026-12-10T11:30:00Z" };
    expect(freshPrice(market, now)).toBeNull();
    expect(valueHoldings([{ asset: assets[0], amount: "1" }], new Map([["solana", market]]), now)).toMatchObject({
      holdings: [{ amount: "1", valueUsd: null }], estimatedUsd: null, oldestPriceAt: null,
    });
  });

  it("tracks principal, realised yield and remaining yield in assets across partial redemption", () => {
    const deposit = { status: "confirmed", action: "deposit", actual_assets: "10000000", actual_shares: "1000000" } as const;
    const redeem = { status: "confirmed", action: "withdraw", actual_assets: "6000000", actual_shares: "500000" } as const;
    expect(earningsFor([deposit, redeem], 500_000n, 6_000_000n)).toEqual({
      principal: "5000000", realised: "1000000", unrealised: "1000000", total: "2000000",
    });
    expect(earningsFor([deposit, redeem], 500_001n, 6_000_000n)).toBeNull();
    expect(earningsFor([deposit], 1_000_000n, 7_000_000n)?.unrealised).toBe("-3000000");
  });

  it("only changes an in-flight status on chain evidence or validated expiry", () => {
    expect(transactionState("pending", "unknown", false)).toBe("pending");
    expect(transactionState("pending", "success", false)).toBe("confirmed");
    expect(transactionState("pending", "failure", false)).toBe("failed");
    expect(transactionState("pending", "unknown", true)).toBe("expired");
    expect(transactionState("confirmed", "failure", true)).toBe("confirmed");
  });

  it.each(earnAssets)("keeps the confirmed %s transaction when the submit response is lost", async (asset) => {
    const receipt: EarnReview = { id: "transaction", asset, action: asset === "JUP" ? "send" : "deposit", status: "confirmed",
      destination: "fixture", expectedAssets: "500000", expectedShares: "0", feeLamports: "5000", minimumSol: "2935160",
      signature: "signed", failure: null, wire: null, wrappedSol: false };
    const transport = vi.fn<EarnTransport>().mockRejectedValueOnce(new Error("Connection closed")).mockResolvedValueOnce(receipt);
    expect(await submitEarnApproval(transport, receipt.id, "original signed bytes")).toEqual(receipt);
    expect(transport.mock.calls.map(([command]) => command)).toEqual([
      { op: "submit", id: receipt.id, wire: "original signed bytes" }, { op: "status", id: receipt.id },
    ]);
  });

  it("keeps an uncertain submission open while the status or RPC is unavailable", async () => {
    const transport = vi.fn<EarnTransport>().mockRejectedValueOnce(new EarnResponseError("Rate limited", 429))
      .mockResolvedValueOnce({ status: "prepared" });
    expect(await submitEarnApproval(transport, "transaction", "signed")).toBeNull();
    transport.mockRejectedValue(new EarnResponseError("Service unavailable", 503));
    expect(await submitEarnApproval(transport, "transaction", "signed")).toBeNull();
  });

  it("reports a rejected approval when the transaction is still prepared", async () => {
    const rejection = new EarnResponseError("New Earn deposits are paused.", 409);
    const transport = vi.fn<EarnTransport>().mockRejectedValueOnce(rejection).mockResolvedValueOnce({ status: "prepared" });
    await expect(submitEarnApproval(transport, "transaction", "signed")).rejects.toBe(rejection);
  });

  it("defaults flags off and pauses new deposits independently of exit access", () => {
    expect(earnFlags({})).toEqual({ deposits: false, auto: false, sends: false });
    expect(earnFlags({ CARE_FUND_EARN_ENABLED: "1", CARE_FUND_EARN_PAUSE_DEPOSITS: "1", CARE_FUND_SEND_ENABLED: "1" }))
      .toEqual({ deposits: false, auto: false, sends: true });
  });

  it("accepts another on-curve recipient and rejects one's own address, malformed addresses and program-derived addresses", () => {
    const owner = Keypair.generate().publicKey;
    const recipient = Keypair.generate().publicKey;
    const [pda] = PublicKey.findProgramAddressSync([owner.toBytes()], TOKEN_PROGRAM_ID);
    expect(externalRecipient(recipient.toBase58(), owner)?.equals(recipient)).toBe(true);
    for (const address of [owner.toBase58(), pda.toBase58(), "not-an-address"]) expect(externalRecipient(address, owner)).toBeNull();
  });

  it("validates an exact wallet-signed message and rejects an altered destination or zero signature", () => {
    const owner = Keypair.generate();
    const make = (destination: PublicKey) => new VersionedTransaction(new TransactionMessage({ payerKey: owner.publicKey,
      recentBlockhash: PublicKey.default.toBase58(), instructions: [SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: destination, lamports: 1 })],
    }).compileToV0Message());
    const original = make(Keypair.generate().publicKey);
    const substituted = make(Keypair.generate().publicKey);
    const serialize = (tx: VersionedTransaction) => Buffer.from(tx.serialize()).toString("base64");
    const unsigned = serialize(original);
    expect(validSignedTransaction(unsigned, unsigned, owner.publicKey.toBase58())).toBeNull();
    original.sign([owner]);
    substituted.sign([owner]);
    expect(validSignedTransaction(unsigned, serialize(original), owner.publicKey.toBase58())?.signature).toBeTruthy();
    expect(validSignedTransaction(unsigned, serialize(substituted), owner.publicKey.toBase58())).toBeNull();
  });

  it("rejects devnet configuration even with a successful RPC response", async () => {
    vi.stubEnv("SOLANA_RPC_URL", "https://rpc.example.test");
    vi.stubGlobal("fetch", vi.fn(async (_input, init) => {
      const req = JSON.parse(String(init.body));
      return Response.json({ jsonrpc: "2.0", result: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1", id: req.id });
    }));
    try { await expect(mainnetRpc()).rejects.toThrow("Solana mainnet RPC required"); }
    finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
  });

  it.each([
    { asset: "SOL", input: "0.001", shares: 900_000n, minimumSol: "5974440" },
    { asset: "USDC", input: "0.5", shares: 454_545n, minimumSol: "2935160" },
    { asset: "USDT", input: "0.5", shares: 454_545n, minimumSol: "2935160" },
  ] as const)("simulates a $input $asset deposit with the Jupiter builder before returning unsigned review bytes", async ({ asset, input, shares, minimumSol }) => {
    const owner = Keypair.generate().publicKey;
    const info = assetInfo(asset);
    const mint = new PublicKey(info.mint);
    const amount = rawAmount(input, info.decimals)!;
    const accountData = tokenAccount(new PublicKey(receiptMints[asset]), owner, shares).data;
    const simulate = vi.fn(async () => ({ value: { err: null, accounts: [{ owner: TOKEN_PROGRAM_ID.toBase58(), data: [accountData.toString("base64"), "base64"] }] } }));
    const tokens = asset === "SOL" ? [] : [{ pubkey: getAssociatedTokenAddressSync(mint, owner), account: tokenAccount(mint, owner, amount) }];
    const rpc = new Connection("https://example.test");
    Object.assign(rpc, { getBalance: async () => 100_000_000, getTokenAccountsByOwner: async () => ({ value: tokens }),
      getAccountInfo: async (key: PublicKey) => key.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: Buffer.alloc(82) } : null,
      getMinimumBalanceForRentExemption: async (size: number) => size === 0 ? 890880 : 2039280,
      getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 }),
      getFeeForMessage: async () => ({ value: 5000 }), simulateTransaction: simulate,
    });
    const prepared = await prepareOnChain(rpc, owner, { asset, action: "deposit", amount });
    expect(prepared).toMatchObject({ expected_assets: amount.toString(), expected_shares: shares.toString(), min_sol_lamports: minimumSol });
    const wire = VersionedTransaction.deserialize(Buffer.from(prepared.unsigned_transaction, "base64"));
    expect(wire.signatures.every((signature) => signature.every((byte) => byte === 0))).toBe(true);
    expect(simulate).toHaveBeenCalledTimes(1);
  });

  it("builds partial withdrawals and full redemptions from on-chain receipt shares", async () => {
    const owner = Keypair.generate().publicKey;
    const mint = new PublicKey(assetInfo("USDC").mint);
    const receipt = new PublicKey(receiptMints.USDC);
    const receiptAccount = { pubkey: getAssociatedTokenAddressSync(receipt, owner), account: tokenAccount(receipt, owner, 1_000_000n) };
    const rpc = new Connection("https://example.test");
    let amount = 500_000n;
    const simulate = vi.fn(async () => ({ value: { err: null,
      accounts: [{ owner: TOKEN_PROGRAM_ID.toBase58(), data: [tokenAccount(mint, owner, amount).data.toString("base64"), "base64"] }],
    } }));
    Object.assign(rpc, { getBalance: async () => 10_000_000, getTokenAccountsByOwner: async () => ({ value: [receiptAccount] }),
      getAccountInfo: async (key: PublicKey) => key.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: Buffer.alloc(82) } : null,
      getMinimumBalanceForRentExemption: async (size: number) => size === 0 ? 890_880 : 2_039_280,
      getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 }),
      getFeeForMessage: async () => ({ value: 5000 }), simulateTransaction: simulate,
    });
    expect(await prepareOnChain(rpc, owner, { asset: "USDC", action: "withdraw", amount })).toMatchObject({
      expected_assets: "500000", expected_shares: "454546", destination: owner.toBase58(), wrapped_sol: false,
    });
    amount = 1_100_000n;
    expect(await prepareOnChain(rpc, owner, { asset: "USDC", action: "redeem", amount: 1_000_000n })).toMatchObject({
      expected_assets: "1100000", expected_shares: "1000000", destination: owner.toBase58(), wrapped_sol: false,
    });
    expect(simulate).toHaveBeenCalledTimes(2);
  });

  it("checks native SOL fees and receiving token-account rent before an external SPL send", async () => {
    const owner = Keypair.generate().publicKey;
    const recipient = Keypair.generate().publicKey;
    const mint = new PublicKey(assetInfo("JUP").mint);
    const source = { pubkey: getAssociatedTokenAddressSync(mint, owner), account: tokenAccount(mint, owner, 2_000_000n) };
    const rpc = new Connection("https://example.test");
    let native = 0;
    const simulate = vi.fn(async () => ({ value: { err: null } }));
    Object.assign(rpc, { getBalance: async () => native, getTokenAccountsByOwner: async () => ({ value: [source] }), getAccountInfo: async () => null,
      getMinimumBalanceForRentExemption: async (size: number) => size === 0 ? 890_880 : 2_039_280,
      getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 }),
      getFeeForMessage: async () => ({ value: 5000 }), simulateTransaction: simulate,
    });
    const send = { asset: "JUP", action: "send", amount: 1_000_000n, destination: recipient.toBase58() } as const;
    await expect(prepareOnChain(rpc, owner, send)).rejects.toThrow("Insufficient native SOL");
    expect(simulate).not.toHaveBeenCalled();
    native = 10_000_000;
    expect(await prepareOnChain(rpc, owner, send)).toMatchObject({
      expected_assets: "1000000", fee_lamports: "5000", min_sol_lamports: "2935160", destination: recipient.toBase58(),
    });
  });
});

vi.mock("@jup-ag/lend/earn", async (load) => ({
  ...await load<typeof import("@jup-ag/lend/earn")>(),
  getLendingTokenDetails: async ({ lendingToken }: { lendingToken: PublicKey }) => {
    const asset = Object.keys(receiptMints).find((key) => receiptMints[key as keyof typeof receiptMints] === lendingToken.toBase58());
    if (!asset || (asset !== "SOL" && asset !== "USDC" && asset !== "USDT")) throw new Error("Unknown mock receipt mint");
    const info = assetInfo(asset);
    return { decimals: info.decimals, asset: new PublicKey(info.mint), address: lendingToken,
      rewardsRate: 0, supplyRate: 350, convertToAssets: 1.1 * 10 ** info.decimals };
  },
}));
