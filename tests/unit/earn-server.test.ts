import { Keypair, SendTransactionError, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import type { EarnTransaction } from "../../src/lib/database.types";
import { earnStatus, submitEarn } from "../../src/lib/earn-server";

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/privy/server", () => ({ verifiedEmbeddedWallet: vi.fn() }));
vi.mock("../../src/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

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
    status: "prepared", last_valid_height: 500, unsigned_transaction: unsigned, signature: null,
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
  const rpc = { getBlockHeight: async () => 100, getSignatureStatuses: async () => ({ value: [null] }), sendRawTransaction };
  const context = { service: { from }, rpc, userId: "fixture-user", wallet } as unknown as Parameters<typeof submitEarn>[0];
  return { context, id: "fixture-transaction", signed, sendRawTransaction };
}

function simulationError(message: string) {
  return new SendTransactionError({ action: "simulate", signature: "", transactionMessage: message, logs: [] });
}

describe("Earn submission recovery", () => {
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
});
