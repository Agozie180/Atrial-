import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { base58 } from "@scure/base";
import BN from "bn.js";
import { lendingRewardRateModelPda, liquidityPda } from "@jup-ag/lend";
import { getDepositIxs, getLendingTokenDetails, getRedeemIxs, getWithdrawIxs } from "@jup-ag/lend/earn";
import { ACCOUNT_SIZE, AccountLayout, createAssociatedTokenAccountIdempotentInstruction,
  createSyncNativeInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, unpackAccount, unpackMint } from "@solana/spl-token";
import { Connection, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type TokenBalance,
  type TransactionInstruction, type VersionedMessage, type VersionedTransactionResponse } from "@solana/web3.js";
import type { EarnAction, EarnAsset } from "./database.types";
import { assetInfo, lendingMarkets, lendingProgram, liquidityProgram, receiptMints, recentApy,
  type EarnRate, type LendingAsset } from "./earn";
import { isWalletAddress } from "./portfolio";

const genesis = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const commitment = "confirmed";
export const earnRpcTimeoutMs = 9_000;
let verifiedRpc: { url: string; until: number; rpc: Promise<Connection> } | undefined;
const mintKey = (asset: EarnAsset) => new PublicKey(assetInfo(asset).mint);
export const associated = (owner: PublicKey, mint: PublicKey) => getAssociatedTokenAddressSync(mint, owner);

export class EarnRequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export async function mainnetRpc() {
  const url = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  if (verifiedRpc?.url === url && verifiedRpc.until > Date.now()) return verifiedRpc.rpc;
  if (new URL(url).protocol !== "https:") throw new Error("Secure mainnet RPC required");
  const rpc = new Connection(url, { commitment, disableRetryOnRateLimit: true,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(earnRpcTimeoutMs) }),
  });
  const check = rpc.getGenesisHash().then((value) => {
    if (value !== genesis) throw new Error("Solana mainnet RPC required");
    return rpc;
  }).catch((error: unknown) => {
    if (verifiedRpc?.rpc === check) verifiedRpc = undefined;
    throw error;
  });
  verifiedRpc = { url, until: Date.now() + 300_000, rpc: check };
  return check;
}

export async function walletView(rpc: Connection, owner: PublicKey) {
  const [native, tokens] = await Promise.all([
    rpc.getBalance(owner, commitment), rpc.getTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, commitment),
  ]);
  if (!Number.isSafeInteger(native)) throw new Error("Invalid native balance");
  const accounts = tokens.value.map(({ pubkey, account }) => unpackAccount(pubkey, account, TOKEN_PROGRAM_ID));
  if (accounts.some((account) => !account.owner.equals(owner))) throw new Error("Invalid token account owner");
  const total = (mint: PublicKey) => accounts.filter((account) => account.mint.equals(mint))
    .reduce((sum, account) => sum + account.amount, 0n);
  const usable = (mint: PublicKey) => accounts.find((account) => account.address.equals(associated(owner, mint)) &&
    account.mint.equals(mint) && account.isInitialized && !account.isFrozen)?.amount ?? 0n;
  return { native: BigInt(native), accounts, total, usable };
}

type WalletView = Awaited<ReturnType<typeof walletView>>;

async function feeForMessage(rpc: Connection, message: VersionedMessage) {
  const { value } = await rpc.getFeeForMessage(message, commitment);
  if (value === null || !Number.isSafeInteger(value) || value < 0) throw new EarnRequestError("The transaction quote expired. Try again.", 409);
  return BigInt(value);
}

export async function solSpendLimits(rpc: Connection, owner: PublicKey, wallet: WalletView, deposits: boolean) {
  if (wallet.native === 0n) return { send: 0n, deposit: 0n };
  const [{ blockhash }, floor, rent] = await Promise.all([
    rpc.getLatestBlockhash(commitment), rpc.getMinimumBalanceForRentExemption(0),
    deposits ? rpc.getMinimumBalanceForRentExemption(ACCOUNT_SIZE) : 0,
  ]);
  // Native sends and SOL deposits each use one signer and the default fee.
  const message = new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions: [] }).compileToV0Message();
  const afterReserve = wallet.native - BigInt(floor) - await feeForMessage(rpc, message);
  const send = afterReserve > 0n ? afterReserve : 0n;
  if (!deposits || afterReserve < 0n) return { send, deposit: 0n };

  const rentFor = (mint: PublicKey) => {
    const account = associated(owner, mint);
    return wallet.accounts.some(({ address }) => address.equals(account)) ? 0n : BigInt(rent);
  };
  const wrappedMint = mintKey("SOL");
  const afterReceiptRent = afterReserve - rentFor(new PublicKey(receiptMints.SOL));
  if (afterReceiptRent < 0n) return { send, deposit: 0n };
  const afterWrapRent = afterReceiptRent - rentFor(wrappedMint);
  return { send, deposit: wallet.usable(wrappedMint) + (afterWrapRent > 0n ? afterWrapRent : 0n) };
}

type Pool = { rate: EarnRate; unit: bigint; assetsPerUnit: bigint };
const pools = new Map<LendingAsset, { rpc: Connection; value: Promise<Pool>; expires: number }>();

async function readPoolDetails(rpc: Connection, asset: LendingAsset) {
  const mint = mintKey(asset);
  const market = new PublicKey(lendingMarkets[asset].account);
  const lendingToken = new PublicKey(receiptMints[asset]);
  const reserve = liquidityPda.getReserve(mint, "main");
  const rewards = lendingRewardRateModelPda.getLendingRewardsRateModel(mint, "main");
  const { context, value: [pool, liquidity, model, receipt] } = await rpc.getMultipleAccountsInfoAndContext(
    [market, reserve, rewards, lendingToken], commitment);
  if (pool?.owner.toBase58() !== lendingProgram || liquidity?.owner.toBase58() !== liquidityProgram ||
      !model?.owner.equals(lendingRewardRateModelPda.getLendingRewardRateModelProgramId("main"))) {
    throw new Error("Unexpected Earn pool accounts");
  }
  const token = unpackMint(lendingToken, receipt);
  if (!token.isInitialized || token.decimals !== assetInfo(asset).decimals) throw new Error("Invalid Earn receipt mint");
  const accounts = new Map([[reserve.toBase58(), liquidity], [rewards.toBase58(), model]]);
  const connection = Object.assign(Object.create(rpc) as Connection, {
    getProgramAccounts: async () => [{ pubkey: market, account: pool }],
    getTokenSupply: async () => ({ context, value: { amount: token.supply.toString() } }),
    getAccountInfoAndContext: async (key: PublicKey) => ({ context, value: accounts.get(key.toBase58()) ?? null }),
  });
  return getLendingTokenDetails({ connection, market: "main", lendingToken });
}

export function lendPool(rpc: Connection, asset: LendingAsset) {
  const cached = pools.get(asset);
  if (cached?.rpc === rpc && cached.expires > Date.now()) return cached.value;
  const value = readPoolDetails(rpc, asset).then((details) => {
    if (details.address.toBase58() !== receiptMints[asset] || details.asset.toBase58() !== assetInfo(asset).mint ||
        details.decimals !== assetInfo(asset).decimals) throw new Error("Unexpected Earn market");
    // The lending SDK returns supply and reward APR in basis points.
    const rewards = Number(details.rewardsRate.toString()) / 100;
    const apr = Number(details.supplyRate.toString()) / 100 + rewards;
    const apy = Math.expm1(365 * Math.log1p(apr / 36_500)) * 100;
    if (!Number.isFinite(apy) || apy < 0 || apy > 1000) throw new Error("Invalid rate");
    return { rate: { variableApy: apy, includesRewards: rewards > 0, checkedAt: new Date().toISOString() },
      unit: 10n ** BigInt(details.decimals), assetsPerUnit: BigInt(details.convertToAssets.toString()) };
  }).catch((error: unknown) => {
    if (pools.get(asset)?.value === value) pools.delete(asset);
    throw error;
  });
  pools.set(asset, { rpc, value, expires: Date.now() + 45_000 });
  return value;
}

export function externalRecipient(address: string, owner: PublicKey) {
  if (!isWalletAddress(address)) return null;
  const key = new PublicKey(address);
  return PublicKey.isOnCurve(key.toBytes()) && !key.equals(owner) ? key : null;
}

export function launchCap(asset: LendingAsset) {
  const value = process.env["CARE_FUND_MAX_" + asset + "_ATOMS"];
  if (value !== undefined) return /^[1-9]\d{0,15}$/.test(value) ? BigInt(value) : 0n;
  return asset === "SOL" ? 250_000_000n : 25_000_000n;
}

type Prepare = { asset: EarnAsset; action: EarnAction; amount: bigint; destination?: string; wrappedSol?: boolean };

export async function prepareOnChain(rpc: Connection, owner: PublicKey, request: Prepare) {
  const { asset, action, amount } = request;
  const mint = mintKey(asset);
  const underlying = associated(owner, mint);
  const instructions: TransactionInstruction[] = [];
  const [wallet, rent, floor] = await Promise.all([
    walletView(rpc, owner), rpc.getMinimumBalanceForRentExemption(ACCOUNT_SIZE), rpc.getMinimumBalanceForRentExemption(0),
  ]);
  let accountRent = 0n;
  let nativeSpent = 0n;
  let expectedAssets = amount;
  let expectedShares = 0n;
  let destination = owner.toBase58();
  let simulatedAccount: PublicKey | undefined;
  let startingAmount = 0n;
  let wrappedSol = false;

  async function ensureAta(holder: PublicKey, token: PublicKey) {
    const key = associated(holder, token);
    if (!(await rpc.getAccountInfo(key, commitment))) accountRent += BigInt(rent);
    instructions.push(createAssociatedTokenAccountIdempotentInstruction(owner, key, holder, token));
    return key;
  }

  if (action === "send") {
    const receiver = request.destination && externalRecipient(request.destination, owner);
    if (!receiver) throw new EarnRequestError("Enter a different, valid Solana wallet address.");
    const receiverAccount = await rpc.getAccountInfo(receiver, commitment);
    if (receiverAccount && (!receiverAccount.owner.equals(SystemProgram.programId) || receiverAccount.data.length || receiverAccount.executable)) {
      throw new EarnRequestError("Use a standard Solana wallet address.");
    }
    destination = receiver.toBase58();
    wrappedSol = asset === "SOL" && request.wrappedSol === true;
    if (asset === "SOL" && !wrappedSol) {
      nativeSpent = amount;
      instructions.push(SystemProgram.transfer({ fromPubkey: owner, toPubkey: receiver, lamports: amount }));
    } else {
      if (wallet.usable(mint) < amount) throw new EarnRequestError("The wallet has insufficient spendable balance for this amount.");
      const recipient = await ensureAta(receiver, mint);
      instructions.push(createTransferCheckedInstruction(underlying, mint, recipient, owner, amount, assetInfo(asset).decimals));
    }
  } else {
    if (asset === "JUP") throw new EarnRequestError("JUP Earn is unavailable.");
    if (amount >= 18_446_744_073_709_551_615n) throw new EarnRequestError("The amount exceeds the protocol limit.");
    const shareMint = new PublicKey(receiptMints[asset]);
    const receipt = associated(owner, shareMint);
    const shareBalance = wallet.usable(shareMint);
    const pool = await lendPool(rpc, asset);
    if (pool.assetsPerUnit <= 0n) throw new EarnRequestError("The protocol quote is unavailable. Try again shortly.", 503);
    const position = shareBalance * pool.assetsPerUnit / pool.unit;
    const args = { asset: mint, signer: owner, connection: rpc, market: "main" as const };
    let operation: TransactionInstruction[];
    if (action === "deposit") {
      if (!recentApy(pool.rate, Date.now())) throw new EarnRequestError("The rate is stale. Refresh the market and try again.", 503);
      if (wallet.total(shareMint) * pool.assetsPerUnit / pool.unit + amount > launchCap(asset)) {
        throw new EarnRequestError("This would exceed the launch cap for this wallet and asset.");
      }
      if (asset === "SOL" && wallet.usable(mint) < amount) {
        nativeSpent = amount - wallet.usable(mint);
        await ensureAta(owner, mint);
        instructions.push(SystemProgram.transfer({ fromPubkey: owner, toPubkey: underlying, lamports: nativeSpent }), createSyncNativeInstruction(underlying));
      } else if (wallet.usable(mint) < amount) {
        throw new EarnRequestError("The wallet has insufficient spendable balance for this amount.");
      }
      await ensureAta(owner, shareMint);
      operation = (await getDepositIxs({ ...args, amount: new BN(amount.toString()) })).ixs;
      simulatedAccount = receipt;
      startingAmount = shareBalance;
      destination = lendingMarkets[asset].vault;
    } else {
      expectedAssets = action === "redeem" ? amount * pool.assetsPerUnit / pool.unit : amount;
      if (expectedAssets <= 0n || (action === "redeem" ? amount > shareBalance : amount > position)) {
        throw new EarnRequestError("The wallet has insufficient shares for this withdrawal.");
      }
      await ensureAta(owner, mint);
      operation = action === "withdraw" ? (await getWithdrawIxs({ ...args, amount: new BN(amount.toString()) })).ixs :
        (await getRedeemIxs({ ...args, shares: new BN(amount.toString()) })).ixs;
      simulatedAccount = underlying;
      startingAmount = wallet.usable(mint);
      expectedShares = action === "redeem" ? amount : (amount * pool.unit + pool.assetsPerUnit - 1n) / pool.assetsPerUnit;
      wrappedSol = asset === "SOL";
    }
    const expectedKeys = [lendingMarkets[asset].account, lendingMarkets[asset].vault, mint.toBase58(), receipt.toBase58(),
      receiptMints[asset], underlying.toBase58(), liquidityProgram, owner.toBase58()];
    if (operation.length !== 1 || operation[0].programId.toBase58() !== lendingProgram ||
        !expectedKeys.every((key) => operation[0].keys.some(({ pubkey }) => pubkey.toBase58() === key)) ||
        operation[0].data.length !== 16 || operation[0].data.readBigUInt64LE(8) !== amount) {
      throw new Error("Unexpected lending instruction");
    }
    instructions.push(...operation);
  }

  const { blockhash, lastValidBlockHeight } = await rpc.getLatestBlockhash(commitment);
  const message = new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions }).compileToV0Message();
  const fee = await feeForMessage(rpc, message);
  const minimumSol = nativeSpent + fee + accountRent + BigInt(floor);
  if (wallet.native < minimumSol) {
    throw new EarnRequestError("Insufficient native SOL for this transaction. Add SOL to cover the amount, network fee and any account rent.");
  }
  const transaction = new VersionedTransaction(message);
  const simulation = await rpc.simulateTransaction(transaction, { commitment, sigVerify: false,
    accounts: simulatedAccount ? { addresses: [simulatedAccount.toBase58()], encoding: "base64" } : undefined,
  });
  if (simulation.value.err) throw new EarnRequestError(action === "withdraw" || action === "redeem" ?
    "This withdrawal could not be simulated. Protocol liquidity may be low or the pool may be paused. Try a smaller amount or wait." :
    "The network simulation rejected this transaction. Check balances and protocol availability, then try again.", 409);
  if (simulatedAccount) {
    const account = simulation.value.accounts?.[0];
    if (!account || account.owner !== TOKEN_PROGRAM_ID.toBase58() || account.data[1] !== "base64") throw new Error("Missing simulation result");
    const delta = AccountLayout.decode(Buffer.from(account.data[0], "base64")).amount - startingAmount;
    if (delta <= 0n) throw new EarnRequestError("This amount is too small or the protocol quote changed. Try again.", 409);
    if (action === "deposit") expectedShares = delta;
    else expectedAssets = delta;
  }
  return { unsigned_transaction: Buffer.from(transaction.serialize()).toString("base64"), last_valid_height: lastValidBlockHeight,
    destination, expected_assets: expectedAssets.toString(), expected_shares: expectedShares.toString(),
    fee_lamports: String(fee), min_sol_lamports: minimumSol.toString(), wrapped_sol: wrappedSol };
}

export function validSignedTransaction(unsigned: string, signed: string, wallet: string) {
  try {
    const original = VersionedTransaction.deserialize(Buffer.from(unsigned, "base64"));
    const bytes = Buffer.from(signed, "base64");
    const transaction = VersionedTransaction.deserialize(bytes);
    if (!bytes.equals(Buffer.from(transaction.serialize())) || transaction.signatures.length !== 1 ||
        transaction.message.header.numRequiredSignatures !== 1 || transaction.message.staticAccountKeys[0]?.toBase58() !== wallet) return null;
    const message = Buffer.from(transaction.message.serialize());
    if (!message.equals(Buffer.from(original.message.serialize()))) return null;
    const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), base58.decode(wallet)]),
      format: "der", type: "spki" });
    const signature = transaction.signatures[0];
    if (!verify(null, message, key, signature)) return null;
    return { bytes, signature: base58.encode(signature) };
  } catch { return null; }
}

export function tokenDelta(before: readonly TokenBalance[] | null | undefined, after: readonly TokenBalance[] | null | undefined,
  owner: string, mint: string) {
  const sum = (rows: readonly TokenBalance[] | null | undefined) => (rows ?? []).filter((row) => row.owner === owner && row.mint === mint)
    .reduce((total, row) => total + BigInt(row.uiTokenAmount.amount), 0n);
  return sum(after) - sum(before);
}

export function actualMovement(transaction: VersionedTransactionResponse, owner: string, asset: EarnAsset, action: EarnAction, amount: string) {
  const meta = transaction.meta;
  if (!meta || meta.err) return null;
  if (action === "send") return { assets: amount, shares: "0" };
  if (asset === "JUP") return null;
  const shares = tokenDelta(meta.preTokenBalances, meta.postTokenBalances, owner, receiptMints[asset]);
  const assets = action === "deposit" ? BigInt(amount) : tokenDelta(meta.preTokenBalances, meta.postTokenBalances, owner, assetInfo(asset).mint);
  if (assets <= 0n || (action === "deposit" ? shares <= 0n : shares >= 0n)) return null;
  return { assets: assets.toString(), shares: (shares < 0n ? -shares : shares).toString() };
}
