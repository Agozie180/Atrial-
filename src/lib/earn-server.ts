import "server-only";
import { PublicKey, SendTransactionError, type Connection } from "@solana/web3.js";
import { spotQuotes } from "./care-fund-server";
import type { EarnAction, EarnAsset, EarnDeposit, EarnPreference, EarnTransaction } from "./database.types";
import { assetInfo, earnAssets, earningsFor, earnFlags, earnResubmitDelayMs, recentApy, receiptMints, transactionState,
  type EarnReview, type EarnSnapshot, type LendingAsset } from "./earn";
import { actualMovement, associated, EarnRequestError, launchCap, lendPool, mainnetRpc, prepareOnChain, solSpendLimits,
  tokenDelta, validSignedTransaction, walletView } from "./earn-chain";
import { decimalAmount, freshPrice } from "./portfolio";
import { verifiedEmbeddedWallet } from "./privy/server";
import type { requireSession } from "./session";
import { createServiceClient } from "./supabase/server";

type Service = NonNullable<ReturnType<typeof createServiceClient>>;
type Context = { service: Service; rpc: Connection; userId: string; wallet: string; owner: PublicKey };
export type PrepareRequest = { id: string; asset: EarnAsset; action: EarnAction; amount?: bigint; destination?: string;
  wrappedSol?: boolean; depositSignature?: string };

export async function earnContext(session: Awaited<ReturnType<typeof requireSession>>): Promise<Context> {
  const service = createServiceClient();
  if (!service) throw new EarnRequestError("Care Fund transactions are temporarily unavailable.", 503);
  const wallet = await verifiedEmbeddedWallet(session.supabase, session.user.id);
  if (!wallet) throw new EarnRequestError("Connect your Atrial embedded wallet in Settings first.", 412);
  return { service, rpc: await mainnetRpc(), userId: session.user.id, wallet, owner: new PublicKey(wallet) };
}

function review(row: EarnTransaction): EarnReview {
  return { id: row.id, asset: row.asset, action: row.action, status: row.status, destination: row.destination,
    expectedAssets: row.expected_assets, expectedShares: row.expected_shares, feeLamports: row.fee_lamports,
    minimumSol: row.min_sol_lamports, signature: row.signature, failure: row.failure,
    wire: row.status === "prepared" || row.status === "pending" ? row.unsigned_transaction : null, wrappedSol: row.wrapped_sol };
}

function transactions({ service, userId, wallet }: Context) {
  return service.from("earn_transactions").select("*").eq("user_id", userId).eq("wallet", wallet);
}

async function getTransaction(ctx: Context, id: string) {
  const { data, error } = await transactions(ctx).eq("id", id).maybeSingle();
  if (error) throw new Error("Transaction ledger unavailable");
  return data;
}

async function replaceTransaction(ctx: Context, row: EarnTransaction, patch: Partial<EarnTransaction>) {
  const { data, error } = await ctx.service.from("earn_transactions").update({ ...patch, updated_at: new Date().toISOString() })
    .eq("user_id", ctx.userId).eq("wallet", ctx.wallet).eq("id", row.id).eq("status", row.status)
    .eq("updated_at", row.updated_at).select("*").maybeSingle();
  if (error) throw new Error("Transaction ledger update unavailable");
  return data;
}

async function updateTransaction(ctx: Context, row: EarnTransaction, patch: Partial<EarnTransaction>) {
  return await replaceTransaction(ctx, row, patch) ?? await getTransaction(ctx, row.id) ?? row;
}

function rejectedByPreflight(error: unknown) {
  if (!(error instanceof SendTransactionError)) return false;
  const { message } = error.transactionError;
  return /^Transaction simulation failed\b/i.test(message) && !/\balready(?: been)? ?processed\b/i.test(message);
}

async function finalizedDetails(ctx: Context, row: EarnTransaction, signature: string) {
  const tx = await ctx.rpc.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
  if (!tx?.meta) return null;
  const movement = actualMovement(tx, ctx.wallet, row.asset, row.action, row.amount);
  return { failed: Boolean(tx.meta.err), fields: {
    block_time: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
    fee_lamports: String(tx.meta.fee),
    actual_assets: movement?.assets ?? null, actual_shares: movement?.shares ?? null,
  } };
}

async function reconcile(ctx: Context, row: EarnTransaction) {
  if (row.status === "confirmed" && row.failure === "accounting-unavailable" && row.signature) {
    const details = await finalizedDetails(ctx, row, row.signature).catch(() => null);
    return details?.fields.actual_assets
      ? updateTransaction(ctx, row, { ...details.fields, failure: null }) : row;
  }
  if (row.status !== "prepared" && row.status !== "pending") return row;
  let state = row.signature
    ? (await ctx.rpc.getSignatureStatuses([row.signature], { searchTransactionHistory: true })).value[0]
    : null;
  const expired = !state && await ctx.rpc.getBlockHeight("finalized") > row.last_valid_height;
  if (expired && row.signature) {
    // Recheck after reading finalized height so an RPC race cannot clear an in-flight signature.
    state = (await ctx.rpc.getSignatureStatuses([row.signature], { searchTransactionHistory: true })).value[0];
  }
  if (state?.confirmationStatus === "finalized" && row.signature) {
    const details = await finalizedDetails(ctx, row, row.signature).catch(() => null);
    const failed = Boolean(state.err || details?.failed);
    return updateTransaction(ctx, row, {
      ...details?.fields, slot: state.slot,
      status: transactionState(row.status, failed ? "failure" : "success", false),
      failure: failed ? "chain-rejected" : details?.fields.actual_assets ? null : "accounting-unavailable",
    });
  }
  if (state || !expired) return row;
  return updateTransaction(ctx, row, { status: transactionState(row.status, "unknown", true), failure: "blockhash-expired" });
}

type WalletView = Awaited<ReturnType<typeof walletView>>;
const nextScan = new Map<string, number>();

async function scanIncoming(ctx: Context, view: WalletView) {
  const now = Date.now();
  for (const [key, expiry] of nextScan) if (expiry <= now) nextScan.delete(key);
  if (nextScan.has(ctx.wallet)) return;
  nextScan.set(ctx.wallet, now + 50_000);
  try {
    const mints: string[] = earnAssets.map((asset) => assetInfo(asset).mint);
    const keys = new Set([ctx.wallet, ...mints.map((mint) => associated(ctx.owner, new PublicKey(mint)).toBase58()),
      ...view.accounts.filter(({ mint }) => mints.includes(mint.toBase58())).slice(0, 8).map(({ address }) => address.toBase58())]);
    const batches = await Promise.all([...keys].map((key) => ctx.rpc.getSignaturesForAddress(new PublicKey(key), { limit: 6 }, "finalized")));
    const unique = [...new Set(batches.flat().filter(({ err }) => !err).sort((a, b) => b.slot - a.slot).map(({ signature }) => signature))].slice(0, 20);
    if (!unique.length) return;
    const transactions = await ctx.rpc.getParsedTransactions(unique, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    const deposits = transactions.flatMap((tx, index): Partial<EarnDeposit>[] => {
      if (!tx?.meta || tx.meta.err || tx.transaction.message.accountKeys.some(({ pubkey, signer }) => signer && pubkey.equals(ctx.owner))) return [];
      const indexOfOwner = tx.transaction.message.accountKeys.findIndex(({ pubkey }) => pubkey.equals(ctx.owner));
      const preNative = tx.meta.preBalances[indexOfOwner] ?? 0;
      const postNative = tx.meta.postBalances[indexOfOwner] ?? 0;
      if (!Number.isSafeInteger(preNative) || !Number.isSafeInteger(postNative)) return [];
      return earnAssets.flatMap((asset) => {
        const change = tokenDelta(tx.meta?.preTokenBalances, tx.meta?.postTokenBalances, ctx.wallet, assetInfo(asset).mint);
        const amount = asset === "SOL" ? change + BigInt(postNative) - BigInt(preNative) : change;
        return amount > 0n ? [{ user_id: ctx.userId, wallet: ctx.wallet, asset, amount: amount.toString(), signature: unique[index],
          slot: tx.slot, block_time: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null }] : [];
      });
    });
    if (deposits.length) {
      const result = await ctx.service.from("earn_deposits").upsert(deposits, { onConflict: "user_id,wallet,signature,asset", ignoreDuplicates: true });
      if (result.error) throw new Error("Incoming deposit could not be recorded");
    }
  } catch (error) {
    nextScan.delete(ctx.wallet);
    throw error;
  }
}

export async function earnSnapshot(ctx: Context, scan: boolean): Promise<EarnSnapshot> {
  const latestResult = await transactions(ctx).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (latestResult.error) throw new Error("Transaction ledger unavailable");
  const latest = latestResult.data ? await reconcile(ctx, latestResult.data).catch(() => latestResult.data) : null;
  const flags = earnFlags(process.env);
  const [view, prefs, ledger, quotes] = await Promise.all([
    walletView(ctx.rpc, ctx.owner),
    ctx.service.from("earn_preferences").select("*").eq("user_id", ctx.userId).eq("wallet", ctx.wallet),
    transactions(ctx).eq("status", "confirmed").order("slot").order("signature").limit(1000),
    spotQuotes().catch(() => new Map()),
  ]);
  if (prefs.error || ledger.error) throw new Error("Earn records unavailable");
  const repairs = await Promise.all(ledger.data.filter((row) => row.id !== latest?.id &&
    row.action !== "send" && row.failure === "accounting-unavailable").slice(-3)
    .map((row) => reconcile(ctx, row).catch(() => row)));
  const repaired = new Map(repairs.map((row) => [row.id, row]));
  const confirmed = ledger.data.map((row) => repaired.get(row.id) ?? row);
  const scanIncomplete = scan && !(await scanIncoming(ctx, view).then(() => true, () => false));
  const incoming = await ctx.service.from("earn_deposits").select("*").eq("user_id", ctx.userId).eq("wallet", ctx.wallet)
    .order("slot", { ascending: false }).order("signature").limit(30);
  if (incoming.error) throw new Error("Deposit ledger unavailable");
  const asOf = new Date().toISOString();
  const positions = await Promise.all(earnAssets.map(async (asset) => {
    const info = assetInfo(asset);
    const mint = new PublicKey(info.mint);
    const wrappedSol = asset === "SOL" ? view.usable(mint).toString() : undefined;
    const walletAmount = (asset === "SOL" ? view.native : view.usable(mint)).toString();
    const pref = prefs.data.find((entry) => entry.asset === asset);
    const defaults = { asset, walletAmount, wrappedSol, depositLimit: null, earningAmount: null, earningUsd: null, earned: null, earnedUsd: null,
      shares: "0", rate: null, maxRedeem: null, optedIn: false, auto: false, goalId: null, suggestion: null };
    if (asset === "JUP") return defaults;
    const shares = view.total(new PublicKey(receiptMints[asset]));
    const spendableShares = view.usable(new PublicKey(receiptMints[asset]));
    const [pool, solLimits] = await Promise.all([
      flags.deposits || shares > 0n || pref ? lendPool(ctx.rpc, asset).catch(() => null) : null,
      asset === "SOL" && (flags.deposits || flags.sends)
        ? solSpendLimits(ctx.rpc, ctx.owner, view, flags.deposits).catch(() => null) : null,
    ]);
    const value = pool ? shares * pool.assetsPerUnit / pool.unit : shares === 0n ? 0n : null;
    const price = freshPrice(quotes.get(info.id), Date.parse(asOf));
    const rate = recentApy(pool?.rate ?? null, Date.now());
    const spendableValue = pool ? spendableShares * pool.assetsPerUnit / pool.unit : null;
    const maxRedeem = spendableValue?.toString() ?? null;
    const ledgerRows = confirmed.filter((row) => row.asset === asset);
    const earned = value === null || confirmed.length === 1000 ? null : earningsFor(ledgerRows, shares, value);
    const available = asset === "SOL" ? solLimits?.deposit : BigInt(walletAmount);
    const headroom = value === null ? 0n : launchCap(asset) - value;
    const depositLimit = flags.deposits && rate && available !== undefined
      ? (headroom <= 0n ? 0n : available < headroom ? available : headroom) : null;
    const autoSinceSlot = pref?.auto_since_slot;
    const candidate = flags.auto && depositLimit && autoSinceSlot != null ? incoming.data.find((row) =>
      row.asset === asset && row.slot > autoSinceSlot && !ledgerRows.some((record) => record.deposit_signature === row.signature)) : null;
    const credit = candidate ? BigInt(candidate.amount) : 0n;
    const suggested = depositLimit !== null && depositLimit < credit ? depositLimit : credit;
    const dollars = (raw: bigint) => price === null ? null : Number(decimalAmount(raw, info.decimals)) * price;
    return { ...defaults, nativeSendLimit: solLimits?.send.toString(), shares: shares.toString(), earningAmount: value?.toString() ?? null,
      earningUsd: value === null ? null : value === 0n ? 0 : dollars(value), earned, earnedUsd: earned ? dollars(BigInt(earned.total)) : null,
      rate, maxRedeem, depositLimit: depositLimit?.toString() ?? null, optedIn: !!pref, auto: autoSinceSlot != null, goalId: pref?.goal_id ?? null,
      suggestion: candidate && suggested > 0n ? { signature: candidate.signature, amount: suggested.toString() } : null };
  }));
  return { positions, flags, latest: latest ? review(latest) : null, asOf, scanIncomplete,
    deposits: incoming.data.slice(0, 6).map(({ asset, signature, amount, slot }) => ({ asset, signature, amount, slot })) };
}

async function preference(ctx: Context, asset: LendingAsset) {
  const { data, error } = await ctx.service.from("earn_preferences").select("*").eq("user_id", ctx.userId)
    .eq("wallet", ctx.wallet).eq("asset", asset).maybeSingle();
  if (error) throw new Error("Earn preferences unavailable");
  return data;
}

export async function saveEarnPreference(ctx: Context, asset: LendingAsset, changes: { auto?: boolean; goalId?: string | null }) {
  const existing = await preference(ctx, asset);
  const flags = earnFlags(process.env);
  const input: Partial<EarnPreference> = { user_id: ctx.userId, wallet: ctx.wallet, asset };
  if (changes.auto !== undefined) {
    if (changes.auto && (!flags.auto || !flags.deposits)) throw new EarnRequestError("Auto-earn approvals are paused.", 409);
    if (!existing) throw new EarnRequestError("Opt in to Earn for this asset first.", 409);
    input.auto_since_slot = changes.auto ? existing.auto_since_slot ?? await ctx.rpc.getSlot("confirmed") : null;
  }
  if (changes.goalId !== undefined) {
    if (!existing) throw new EarnRequestError("Opt in to Earn for this asset first.", 409);
    input.goal_id = changes.goalId;
  }
  const { error } = await ctx.service.from("earn_preferences").upsert(input, { onConflict: "user_id,wallet,asset" });
  if (error?.code === "23503") throw new EarnRequestError("Choose a savings goal in your own account.", 409);
  if (error) throw new Error("Earn preferences unavailable");
}

function checkAction(action: EarnAction, automatic: boolean) {
  const flags = earnFlags(process.env);
  if (action === "deposit" && (!flags.deposits || (automatic && !flags.auto))) throw new EarnRequestError("New Earn deposits are paused.", 409);
  if (action === "send" && !flags.sends) throw new EarnRequestError("External sends are temporarily unavailable in Atrial.", 409);
}

export async function prepareEarn(ctx: Context, request: PrepareRequest) {
  const prior = await getTransaction(ctx, request.id);
  if (prior) return review(await reconcile(ctx, prior));
  checkAction(request.action, Boolean(request.depositSignature));
  const ongoing = await transactions(ctx).in("status", ["prepared", "pending"]).maybeSingle();
  if (ongoing.error) throw new Error("Transaction ledger unavailable");
  if (ongoing.data) {
    const checked = await reconcile(ctx, ongoing.data);
    if (checked.status === "prepared" || checked.status === "pending") throw new EarnRequestError("Finish or cancel the existing transaction first.", 409);
  }
  const pref = request.asset !== "JUP" && request.action !== "send" ? await preference(ctx, request.asset) : null;
  if (request.action === "deposit" && !pref) throw new EarnRequestError("Opt in to Earn for this asset first.", 409);
  if (request.depositSignature) {
    const { data, error } = await ctx.service.from("earn_deposits").select("slot,amount").eq("user_id", ctx.userId)
      .eq("wallet", ctx.wallet).eq("asset", request.asset).eq("signature", request.depositSignature).maybeSingle();
    if (error) throw new Error("Earn deposit lookup unavailable");
    if (request.action !== "deposit" || !data || pref?.auto_since_slot == null || data.slot <= pref.auto_since_slot ||
      !request.amount || request.amount > BigInt(data.amount)) throw new EarnRequestError("This deposit is unavailable for auto-earn approval.", 409);
  }
  let amount = request.amount;
  if (!amount && request.action === "redeem" && request.asset !== "JUP") {
    const view = await walletView(ctx.rpc, ctx.owner);
    amount = view.usable(new PublicKey(receiptMints[request.asset]));
  }
  if (!amount) throw new EarnRequestError("Enter a positive amount within the precision of this asset.");
  const chain = await prepareOnChain(ctx.rpc, ctx.owner, { ...request, amount });
  const { data, error } = await ctx.service.from("earn_transactions").insert({ ...chain, id: request.id, user_id: ctx.userId,
    wallet: ctx.wallet, action: request.action, asset: request.asset, amount: amount.toString(), goal_id: pref?.goal_id ?? null,
    protocol: request.action === "send" ? null : "jupiter-lend", deposit_signature: request.depositSignature ?? null }).select("*").single();
  if (error?.code === "23505") {
    const existing = await getTransaction(ctx, request.id);
    if (existing) return review(existing);
    throw new EarnRequestError("This deposit or wallet already has a transaction. Refresh to view it.", 409);
  }
  if (error) throw new Error("Transaction ledger unavailable");
  return review(data);
}

export async function submitEarn(ctx: Context, id: string, signed: string) {
  let row = await getTransaction(ctx, id);
  if (!row) throw new EarnRequestError("This transaction is unavailable.", 404);
  if (!["prepared", "pending"].includes(row.status)) return review(row);
  checkAction(row.action, !!row.deposit_signature);
  if (row.deposit_signature && row.asset !== "JUP" && (await preference(ctx, row.asset))?.auto_since_slot == null) {
    throw new EarnRequestError("Auto-earn approvals are turned off for this asset.", 409);
  }
  const signedTransaction = validSignedTransaction(row.unsigned_transaction, signed, ctx.wallet);
  if (!signedTransaction) throw new EarnRequestError("Wallet signature could not be verified. Review the transaction again.");
  row = await reconcile(ctx, row);
  const firstSubmission = row.status === "prepared";
  if (!firstSubmission && (row.status !== "pending" || row.signature !== signedTransaction.signature ||
      Date.now() - Date.parse(row.updated_at) < earnResubmitDelayMs)) {
    return review(row);
  }
  const claimed = await replaceTransaction(ctx, row, firstSubmission ? { status: "pending", signature: signedTransaction.signature } : {});
  if (!claimed) return review(await getTransaction(ctx, id) ?? row);
  row = claimed;
  // The signature is persisted before submission. Re-sends use the identical wire bytes and signature.
  try {
    await ctx.rpc.sendRawTransaction(signedTransaction.bytes, { maxRetries: 3, preflightCommitment: "confirmed" });
  } catch (error) {
    // A repeat or an ambiguous RPC error may refer to a transaction already submitted.
    if (firstSubmission && rejectedByPreflight(error)) {
      row = await updateTransaction(ctx, row, { status: "failed", failure: "preflight-rejected" });
    }
  }
  return review(row);
}

export async function earnStatus(ctx: Context, id: string, cancel: boolean) {
  const row = await getTransaction(ctx, id);
  if (!row) throw new EarnRequestError("This transaction is unavailable.", 404);
  if (cancel && row.status === "prepared") return review(await updateTransaction(ctx, row, { status: "cancelled", failure: "wallet-cancelled" }));
  return review(await reconcile(ctx, row));
}
