import { Keypair, SendTransactionError, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EarnTransaction } from "../../src/lib/database.types";
import { assetInfo, earnResubmitDelayMs, receiptMints } from "../../src/lib/earn";
import * as earnChain from "../../src/lib/earn-chain";
import { earnContext, earnSnapshot, earnStatus, submitEarn } from "../../src/lib/earn-server";

import { verifiedActiveWallet } from "../../src/lib/privy/server";
import { createServiceClient } from "../../src/lib/supabase/server";

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/care-fund-server", () => ({ spotQuotes: async () => new Map() }));
vi.mock("../../src/lib/privy/server", () => ({ verifiedActiveWallet: vi.fn() }));
vi.mock("../../src/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

it.each([
  { enabled: undefined, paused: undefined },
  { enabled: "1", paused: "1" },
])("returns fresh Earn rates for a new wallet when deposits are off ($enabled, $paused)", async ({ enabled, paused }) => {
  vi.stubEnv("CARE_FUND_EARN_ENABLED", enabled);
  vi.stubEnv("CARE_FUND_EARN_PAUSE_DEPOSITS", paused);
  vi.stubEnv("CARE_FUND_SEND_ENABLED", undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  const quoteTime = Date.now() + 3_000;
  const apys = { SOL: 3.92, USDC: 3.27, USDT: 4.33 };
  const pool = vi.spyOn(earnChain, "lendPool").mockImplementation(async (_rpc, asset) => {
    vi.setSystemTime(quoteTime);
    const unit = 10n ** BigInt(assetInfo(asset).decimals);
    return { rate: { variableApy: apys[asset], includesRewards: false, checkedAt: new Date().toISOString() }, unit, assetsPerUnit: unit };
  });

  const owner = Keypair.generate().publicKey;
  const query = Object.assign(Promise.resolve({ data: [], error: null }), {
    select() { return this; },
    eq() { return this; },
    order() { return this; },
    limit() { return this; },
    maybeSingle: async () => ({ data: null, error: null }),
  });
  const ctx = { owner, wallet: owner.toBase58(), userId: "fixture-user", service: { from: () => query }, rpc: {
    getBalance: async () => 0, getTokenAccountsByOwner: async () => ({ value: [] }),
  } } as unknown as Parameters<typeof earnSnapshot>[0];

  try {
    const snapshot = await earnSnapshot(ctx, false);
    expect(snapshot.flags.deposits).toBe(false);
    expect(snapshot.positions.map(({ asset, rate, depositLimit }) => [asset, rate?.variableApy ?? null, depositLimit])).toEqual([
      ["SOL", apys.SOL, null], ["USDC", apys.USDC, null], ["USDT", apys.USDT, null], ["JUP", null, null],
    ]);
    expect(Date.parse(snapshot.asOf)).toBeGreaterThanOrEqual(quoteTime);
  } finally {
    pool.mockRestore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
});

function fixture(error: Error) {
  const owner = Keypair.generate();
  const message = new TransactionMessage({
    payerKey: owner.publicKey, recentBlockhash: "11111111111111111111111111111111", instructions: [],
  }).compileToV0Message();
  const transaction = new VersionedTransaction(message);
  const unsigned = Buffer.from(transaction.serialize()).toString("base64");
  transaction.sign([owner]);
  const signed = Buffer.from(transaction.serialize()).toString("base64");
  const wallet = owner.publicKey.toBase58();
  let row: Partial<EarnTransaction> = {
    id: "fixture-transaction", user_id: "fixture-user", wallet, asset: "USDC", action: "withdraw",
    status: "prepared", amount: "1000000", last_valid_height: 500, unsigned_transaction: unsigned, signature: null,
    failure: null, updated_at: new Date().toISOString(),
  };

  const from = () => {
    const filters = new Map<keyof EarnTransaction, unknown>();
    let patch: Partial<EarnTransaction> | undefined;
    const query = {
      eq: (field: keyof EarnTransaction, value: unknown) => { filters.set(field, value); return query; },
      select: () => query,
      update: (data: Partial<EarnTransaction>) => { patch = data; return query; },
      maybeSingle: async () => {
        if ([...filters].some(([field, value]) => row[field] !== value)) return { data: null, error: null };
        if (patch) row = { ...row, ...patch };
        return { data: row, error: null };
      },
    };
    return query;
  };
  const sendRawTransaction = vi.fn().mockRejectedValue(error);
  const rpc = {
    getBlockHeight: vi.fn().mockResolvedValue(100),
    getSignatureStatuses: vi.fn().mockResolvedValue({ value: [null] }),
    getTransaction: vi.fn().mockResolvedValue(null),
    sendRawTransaction,
  };
  const context = { service: { from }, rpc, userId: "fixture-user", wallet } as unknown as Parameters<typeof submitEarn>[0];
  return { context, id: "fixture-transaction", signed, rpc, sendRawTransaction };
}

function simulationError(message: string) {
  return new SendTransactionError({ action: "simulate", signature: "", transactionMessage: message, logs: [] });
}

describe("Earn submission recovery", () => {
  afterEach(() => vi.useRealTimers());

  it("unlocks the wallet after a definite first-submission preflight rejection", async () => {
    const { context, id, signed, sendRawTransaction } = fixture(simulationError("Transaction simulation failed: insufficient funds"));
    expect(await submitEarn(context, id, signed)).toMatchObject({ status: "failed", failure: "preflight-rejected" });
    expect(await earnStatus(context, id, false)).toMatchObject({ status: "failed", failure: "preflight-rejected" });
    expect(sendRawTransaction).toHaveBeenCalledOnce();
  });

  it.each([
    new Error("The RPC response timed out"),
    simulationError("Transaction simulation failed: This transaction has already been processed"),
  ])("keeps ambiguous broadcasts pending for reconciliation", async (error) => {
    const { context, id, signed, sendRawTransaction } = fixture(error);
    expect(await submitEarn(context, id, signed)).toMatchObject({ status: "pending", failure: null });
    expect(await submitEarn(context, id, signed)).toMatchObject({ status: "pending", failure: null });
    expect(sendRawTransaction).toHaveBeenCalledOnce();
  });

  it("retries the same signature once per cooldown, including concurrent attempts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { context, id, signed, sendRawTransaction } = fixture(new Error("Connection closed"));
    const first = await submitEarn(context, id, signed);
    expect(first.status).toBe("pending");
    expect(first.wire).toBeTruthy();
    vi.setSystemTime(Date.now() + earnResubmitDelayMs);
    const results = await Promise.all([submitEarn(context, id, signed), submitEarn(context, id, signed)]);
    expect(results.map(({ signature }) => signature)).toEqual([first.signature, first.signature]);
    expect(sendRawTransaction).toHaveBeenCalledTimes(2);
    expect(sendRawTransaction.mock.calls[1][0]).toEqual(sendRawTransaction.mock.calls[0][0]);
  });

  it("records finality while details are unavailable and recovers accounting later", async () => {
    const { context, id, signed, rpc } = fixture(new Error("Connection closed"));
    await submitEarn(context, id, signed);
    rpc.getSignatureStatuses.mockResolvedValue({ value: [{ slot: 101, confirmationStatus: "finalized", err: null }] });
    rpc.getTransaction.mockRejectedValueOnce(new Error("Transaction details temporarily unavailable"));
    expect(await earnStatus(context, id, false)).toMatchObject({ status: "confirmed", failure: "accounting-unavailable", wire: null });
    const balances = (shares: string, assets: string) => [
      { owner: context.wallet, mint: receiptMints.USDC, uiTokenAmount: { amount: shares } },
      { owner: context.wallet, mint: assetInfo("USDC").mint, uiTokenAmount: { amount: assets } },
    ];
    rpc.getTransaction.mockResolvedValue({ slot: 101, blockTime: 1_800_000_000,
      meta: { err: null, fee: 5000, preTokenBalances: balances("2000000", "0"), postTokenBalances: balances("1000000", "1000000") },
    });
    expect(await earnStatus(context, id, false)).toMatchObject({ status: "confirmed", failure: null, feeLamports: "5000" });
  });

  it("records finalized failure when transaction details are missing", async () => {
    const { context, id, signed, rpc } = fixture(new Error("Connection closed"));
    await submitEarn(context, id, signed);
    rpc.getSignatureStatuses.mockResolvedValue({ value: [{ slot: 101, confirmationStatus: "finalized", err: "AccountNotFound" }] });
    expect(await earnStatus(context, id, false)).toMatchObject({ status: "failed", failure: "chain-rejected", wire: null });
  });
});

it("reserves the network fee, minimum balance and missing token-account rent in SOL shortcuts", async () => {
  const owner = Keypair.generate().publicKey;
  const receiver = Keypair.generate().publicKey;
  const rpc = {
    getBalance: async () => 100_000_000,
    getTokenAccountsByOwner: async () => ({ value: [] }),
    getMinimumBalanceForRentExemption: async (size: number) => size === 0 ? 890_880 : 2_039_280,
    getLatestBlockhash: async () => ({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 500 }),
    getFeeForMessage: async () => ({ value: 5000 }),
    getAccountInfo: async () => null,
    simulateTransaction: async () => ({ value: { err: null } }),
  } as unknown as Connection;
  const limits = await earnChain.solSpendLimits(rpc, owner, await earnChain.walletView(rpc, owner), true);
  expect(limits).toEqual({ send: 99_104_120n, deposit: 95_025_560n });
  const quote = await earnChain.prepareOnChain(rpc, owner, { asset: "SOL", action: "send", destination: receiver.toBase58(), amount: limits.send });
  expect(quote).toMatchObject({ expected_assets: "99104120", min_sol_lamports: "100000000" });
});

describe("Earn active wallet context", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads balances for the requested verified wallet instead of the empty embedded wallet", async () => {
    const address = Keypair.generate().publicKey.toBase58();
    const session = { supabase: {}, user: { id: "fixture-user" } } as Parameters<typeof earnContext>[0];
    const query = Object.assign(Promise.resolve({ data: [], error: null }), {
      select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
      maybeSingle: async () => ({ data: null, error: null }),
    });
    vi.mocked(createServiceClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createServiceClient>);
    vi.mocked(verifiedActiveWallet).mockResolvedValue(address);
    const getBalance = vi.fn().mockResolvedValue(1_000_000_000);
    vi.spyOn(earnChain, "mainnetRpc").mockResolvedValue({ getBalance,
      getTokenAccountsByOwner: async () => ({ value: [] }),
    } as unknown as Connection);
    vi.spyOn(earnChain, "lendPool").mockRejectedValue(new Error("unavailable"));
    const ctx = await earnContext(session, address);
    expect(verifiedActiveWallet).toHaveBeenCalledWith(session.supabase, "fixture-user", address);
    const snapshot = await earnSnapshot(ctx, false);
    expect(getBalance).toHaveBeenCalledWith(ctx.owner, "confirmed");
    expect(ctx.owner.toBase58()).toBe(address);
    expect(snapshot.positions.find(({ asset }) => asset === "SOL")?.walletAmount).toBe("1000000000");
  });

  it("rejects an unlinked address before accessing the chain", async () => {
    vi.mocked(createServiceClient).mockReturnValue({} as ReturnType<typeof createServiceClient>);
    vi.mocked(verifiedActiveWallet).mockResolvedValue(null);
    const rpc = vi.spyOn(earnChain, "mainnetRpc");
    const session = { supabase: {}, user: { id: "fixture-user" } } as Parameters<typeof earnContext>[0];
    await expect(earnContext(session, Keypair.generate().publicKey.toBase58())).rejects.toMatchObject({ status: 412 });
    expect(rpc).not.toHaveBeenCalled();
  });
});
