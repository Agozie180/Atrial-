"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ExternalLink, RefreshCw } from "lucide-react";
import type { EarnAction, EarnAsset, GoalWithCare } from "@/lib/database.types";
import { assetInfo, displayAmount, EarnResponseError, earnResubmitDelayMs, rawAmount, recentApy, submitEarnApproval,
  type EarnCommand, type EarnPosition, type EarnReview, type EarnSnapshot, type EarnTransport } from "@/lib/earn";
import { estimatedMoney } from "@/lib/portfolio";

export type { EarnTransport } from "@/lib/earn";

export async function requestEarn(body: EarnCommand & { wallet: string }, signal?: AbortSignal) {
  const response = await fetch("/api/care-fund/earn", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new EarnResponseError(data?.error ?? "Care Fund is temporarily unavailable. Try again.",
    response.ok ? 502 : response.status);
  return data;
}

const actionLabels: Record<EarnAction, string> = { deposit: "Earn deposit", withdraw: "Partial withdrawal", redeem: "Redeem all", send: "External withdrawal" };
const statusLabels = { prepared: "Ready for approval", pending: "Pending Solana finality", confirmed: "Confirmed", failed: "Failed on Solana",
  expired: "Transaction expired", cancelled: "Approval cancelled" };
const timeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const format = (raw: string, asset: EarnAsset) => displayAmount(raw, asset) + " " + asset;
const explorer = (sig: string) => "https://explorer.solana.com/tx/" + sig;
type GoalOption = Pick<GoalWithCare, "id" | "name">;
type Draft = { position: EarnPosition; action: EarnAction };

export function EarnPanel({ goals, sign, signingReady = true, transport, onSnapshot, refreshVersion = 0 }: {
  goals: GoalOption[];
  sign: (wire: string) => Promise<string>;
  signingReady?: boolean;
  transport: EarnTransport;
  refreshVersion?: number;
  onSnapshot?: (snapshot: EarnSnapshot) => void;
}) {
  const [snapshot, setSnapshot] = useState<EarnSnapshot | null>(null);
  const [checkedAt, setCheckedAt] = useState(0);
  const [review, setReview] = useState<EarnReview | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [amount, setAmount] = useState("");
  const [destination, setDestination] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [wrapped, setWrapped] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingAuto, setSavingAuto] = useState<{ asset: EarnAsset; enabled: boolean } | null>(null);
  const [savingGoal, setSavingGoal] = useState<{ asset: EarnAsset; goalId: string | null } | null>(null);
  const [goalError, setGoalError] = useState<{ asset: EarnAsset; message: string } | null>(null);
  const working = useRef(false);
  const revision = useRef(0);
  const snapshotClock = useRef<{ asOf: number; receivedAt: number } | null>(null);
  const reviewStatus = useRef<EarnReview | null>(null);
  const signedApproval = useRef<{ id: string; wire: string; retryAt: number } | null>(null);
  const transaction = useRef<HTMLDivElement>(null);
  const focusTransaction = useRef(false);

  const showReview = useCallback((value: EarnReview | null) => {
    if (value?.id !== signedApproval.current?.id || (value?.status !== "prepared" && value?.status !== "pending")) {
      signedApproval.current = null;
    }
    setCheckingId((current) => value?.status === "prepared" && value.id === current ? current : null);
    reviewStatus.current = value;
    setReview(value);
  }, []);

  const load = useCallback(async (signal?: AbortSignal, scan = true) => {
    const generation = ++revision.current;
    const clock = snapshotClock.current;
    const current = reviewStatus.current;
    // Advance the last server timestamp using elapsed time on this device.
    if (clock) setCheckedAt(clock.asOf + (performance.now() - clock.receivedAt));
    const next = await transport({ op: "snapshot", scan }, signal) as EarnSnapshot;
    if (signal?.aborted || generation !== revision.current) return;
    const asOf = Date.parse(next.asOf);
    snapshotClock.current = { asOf, receivedAt: performance.now() };
    setCheckedAt(asOf);
    setSnapshot(next);
    setRefreshError("");
    onSnapshot?.(next);
    if (next.latest && !working.current && reviewStatus.current === current && (!current || current.id === next.latest.id)) {
      showReview(next.latest);
    }
  }, [onSnapshot, showReview, transport]);

  // Creating the first goal or deleting a goal can change allocations in the database.
  const goalIds = goals.map((goal) => goal.id).join(",");
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { if (!working.current && !document.hidden) void load(controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted && !snapshotClock.current && !working.current) {
        setRefreshError(error instanceof Error ? error.message : "Wallet data is unavailable.");
      }
    }); };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [goalIds, load, refreshVersion]);

  const id = review?.id;
  const status = review?.status;
  const checkingSubmission = id === checkingId;
  useEffect(() => {
    if (!id || (status !== "pending" && !checkingSubmission)) return;
    const controller = new AbortController();
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading || working.current) return;
      const current = reviewStatus.current;
      if (current?.id !== id || (!checkingSubmission && current.status !== "pending")) return;
      reading = true;
      const approval = signedApproval.current;
      const retry = approval?.id === id && Date.now() >= approval.retryAt;
      const signal = controller.signal;
      try {
        const statusRequest = { op: "status", id } as const;
        const next = await (retry
          ? submitEarnApproval(transport, id, approval.wire, signal)
            .finally(() => { approval.retryAt = Date.now() + earnResubmitDelayMs; })
          : transport(statusRequest, signal)) as EarnReview | null;
        if (next && next.status !== "prepared" && !signal.aborted && !working.current && reviewStatus.current === current) {
          showReview(next);
          if (next.status !== "pending") void load(undefined, false).catch(() => undefined);
        }
      } catch (failure) {
        if (retry && checkingSubmission && failure instanceof EarnResponseError && !signal.aborted &&
            !working.current && reviewStatus.current === current) {
          signedApproval.current = null;
          setCheckingId(null);
          setError(failure.message);
        }
      }
      finally { reading = false; }
    }, 7000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [checkingSubmission, id, load, showReview, status, transport]);

  useEffect(() => {
    if (!focusTransaction.current || !transaction.current) return;
    focusTransaction.current = false;
    transaction.current.focus({ preventScroll: true });
  }, [draft, review]);

  async function run(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    ++revision.current;
    setBusy(true);
    setError("");
    try { await task(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Care Fund temporarily unavailable."); }
    finally { working.current = false; setBusy(false); }
  }

  const locked = review?.status === "pending" || review?.status === "prepared";
  function begin(position: EarnPosition, action: EarnAction, initialAmount?: string) {
    focusTransaction.current = true;
    setDraft({ position, action });
    showReview(null);
    setAmount(initialAmount ? displayAmount(initialAmount, position.asset) : "");
    setDestination("");
    setConfirmation("");
    setWrapped(position.asset === "SOL" && action === "send" && BigInt(position.wrappedSol ?? "0") > 0n);
    setError("");
  }

  function prepare(command: Omit<Extract<EarnCommand, { op: "prepare" }>, "op" | "id">) {
    return run(async () => {
      const result = await transport({ ...command, op: "prepare", id: crypto.randomUUID() }) as EarnReview;
      focusTransaction.current = true;
      showReview(result);
      setDraft(null);
    });
  }

  function reviewDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    if (draft.action === "send" && destination.trim() !== confirmation.trim()) {
      setError("The destination addresses must match exactly."); return;
    }
    const { asset } = draft.position;
    const suggested = draft.action === "deposit" && draft.position.suggestion;
    const requested = suggested && rawAmount(amount.trim(), assetInfo(asset).decimals);
    void prepare({ asset, action: draft.action,
      ...(draft.action === "redeem" ? {} : { amount: amount.trim() }),
      ...(suggested && requested && requested <= BigInt(suggested.amount) ? { depositSignature: suggested.signature } : {}),
      ...(draft.action === "send" ? { destination: destination.trim(), wrappedSol: wrapped } : {}) });
  }

  function approve(current: EarnReview) {
    return run(async () => {
      if (current.status !== "prepared" || !signingReady) return;
      if (!current.wire) throw new Error("This approval expired. Refresh the transaction status.");
      let wire: string;
      try { wire = await sign(current.wire); }
      catch { throw new Error("Wallet approval was declined or unavailable. You can retry or cancel."); }
      const approval = { id: current.id, wire, retryAt: Date.now() + earnResubmitDelayMs };
      signedApproval.current = approval;
      setCheckingId(current.id);
      try {
        const next = await submitEarnApproval(transport, current.id, wire);
        if (next && next.status !== "prepared") {
          showReview(next);
          if (next.status !== "pending") void load(undefined, false).catch(() => undefined);
        }
      } catch (failure) {
        signedApproval.current = null;
        setCheckingId(null);
        throw failure;
      }
      finally { approval.retryAt = Date.now() + earnResubmitDelayMs; }
    });
  }

  async function checkStatus(current: EarnReview) {
    const next = await transport({ op: "status", id: current.id }).catch(() => null) as EarnReview | null;
    if (!next || (next.status === "prepared" && (checkingSubmission || current.status !== "prepared"))) return;
    showReview(next);
    return next;
  }

  function setPreference(asset: EarnAsset, option: { auto?: boolean; goalId?: string | null } = {}) {
    return run(async () => {
      const { auto, goalId } = option;
      if (auto !== undefined) setSavingAuto({ asset, enabled: auto });
      if (goalId !== undefined) {
        setSavingGoal({ asset, goalId });
        setGoalError(null);
      }
      try {
        await transport({ op: "preference", asset, ...option });
        setSnapshot((current) => current && {
          ...current,
          positions: current.positions.map((position) => position.asset === asset ? { ...position, optedIn: true,
            ...(auto !== undefined && { auto, suggestion: auto ? position.suggestion : null }),
            ...(goalId !== undefined && { goalId }),
          } : position),
        });
        void load(undefined, false).catch(() => undefined);
      } catch (failure) {
        if (goalId === undefined) throw failure;
        setGoalError({ asset, message: failure instanceof EarnResponseError ? failure.message : "Could not save the goal allocation. Try again." });
      } finally {
        setSavingAuto(null);
        setSavingGoal(null);
      }
    });
  }

  const draftBalance = draft ? (draft.action === "deposit" ? draft.position.depositLimit ?? "0" :
    draft.action === "withdraw" ? draft.position.maxRedeem ?? "0" :
      draft.position.asset === "SOL"
        ? (wrapped ? draft.position.wrappedSol : draft.position.nativeSendLimit) ?? "0"
        : draft.position.walletAmount) : "0";
  const issue = error && <p role="alert" className="form-message error-message">{error}</p>;
  const transactionAsset = draft?.position.asset ?? review?.asset;
  const transactionDetails = (draft || review) && <div className="earn-transaction" ref={transaction} tabIndex={-1}>
    {draft && <form className="list-card stack-form" aria-label="Prepare Earn transaction" onSubmit={reviewDraft}>
      <h3>{actionLabels[draft.action]} · {draft.position.asset}</h3>
      {draft.action !== "redeem" ? <>
        <label className="field"><span>Amount ({draft.position.asset})</span><input required inputMode="decimal" maxLength={32} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <div className="wallet-controls">{[25, 50, 100].map((percent) => <button type="button" className="button secondary small-button" key={percent}
          disabled={draftBalance === "0"}
          onClick={() => setAmount(displayAmount((BigInt(draftBalance) * BigInt(percent) / 100n).toString(), draft.position.asset))}>{percent}%</button>)}</div>
      </> : <p className="small muted">Redeem all available receipt shares to your active wallet.</p>}
      {draft.action === "deposit" && draft.position.asset !== "SOL" &&
        <p className="small muted">Your active wallet needs native SOL for the network fee and any token-account rent.</p>}
      {draft.action === "send" && <>
        <p className="small muted">Solana mainnet only. Check that the recipient supports the asset. Confirmed transfers are irreversible.</p>
        {draft.position.asset === "SOL" && !wrapped && <p className="small muted">Percentage shortcuts reserve native SOL for the network fee and minimum balance.</p>}
        {draft.position.asset === "SOL" && draft.position.wrappedSol !== "0" && <label className="small"><input type="checkbox" checked={wrapped} onChange={(event) => setWrapped(event.target.checked)} /> Send wrapped SOL</label>}
        <label className="field"><span>Destination Solana address</span><input autoComplete="off" required maxLength={44} value={destination} onChange={(event) => setDestination(event.target.value)} /></label>
        <label className="field"><span>Confirm destination address</span><input autoComplete="off" required maxLength={44} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      </>}
      {issue}
      <div className="wallet-controls"><button className="button primary small-button" type="submit" disabled={busy}>
        {busy ? "Preparing transaction…" : <>Review transaction <ArrowRight size={15} /></>}
      </button>
        <button className="button secondary small-button" type="button" onClick={() => { setDraft(null); setError(""); }} disabled={busy}>Cancel</button></div>
    </form>}
    {!draft && review && <div className="list-card section-stack" aria-label="Earn transaction status">
      <div><h3>{actionLabels[review.action]}</h3><p role="status"><strong>{checkingSubmission ? "Checking submission" : statusLabels[review.status]}</strong></p></div>
      <dl className="earn-metrics small"><dt>{review.action === "redeem" ? "Estimated amount" : "Amount"}</dt>
        <dd>{review.wrappedSol ? displayAmount(review.expectedAssets, "SOL") + " wrapped SOL" : format(review.expectedAssets, review.asset)}</dd>
        {review.expectedShares !== "0" && <><dt>{review.action === "deposit" ? "Estimated receipt shares" : "Receipt shares to burn"}</dt><dd>{displayAmount(review.expectedShares, review.asset)}</dd></>}
        {review.action !== "send" && <><dt>Protocol</dt><dd>Jupiter Lend</dd></>}
        <dt>Destination</dt><dd className="wrap-content">{review.destination}</dd>
        <dt>Network fee</dt><dd>{format(review.feeLamports, "SOL")}</dd>
        <dt>Minimum native SOL</dt><dd>{format(review.minimumSol, "SOL")} includes the fee, applicable rent and required balance</dd>
      </dl>
      {review.signature && review.failure !== "preflight-rejected" &&
        <a className="text-link" href={explorer(review.signature)} target="_blank" rel="noreferrer">View on Solana Explorer <ExternalLink size={14} /></a>}
      {review.failure === "preflight-rejected" && <p className="small muted">Solana rejected the transaction during simulation. Refresh your balances and review a new transaction.</p>}
      {review.failure === "accounting-unavailable" && <p className="small muted">Atrial is still syncing the balance details for this confirmed transaction.</p>}
      {issue}
      {review.status === "prepared" && !checkingSubmission && <div className="wallet-controls">
        <button type="button" className="button primary small-button" disabled={busy || !signingReady} onClick={() => approve(review)}>
          {busy ? "Waiting for approval…" : !signingReady ? "Connecting wallet…" : "Approve in wallet"}
        </button>
        <button type="button" className="button secondary small-button" disabled={busy} onClick={() => run(async () => showReview(await transport({ op: "cancel", id: review.id }) as EarnReview))}>Cancel approval</button>
      </div>}
      {(checkingSubmission || review.status === "pending") && <div className="wallet-controls">
        <button type="button" className="button secondary small-button" disabled={busy} onClick={() => run(async () => {
          const next = await checkStatus(review);
          if (next && next.status !== "pending") void load(undefined, false).catch(() => undefined);
        })}>
          {busy ? "Checking transaction…" : "Check transaction status"}
        </button>
      </div>}
    </div>}
    </div>;

  return <section className="panel section-stack earn-panel" aria-label="Care Fund Earn">
    <div className="panel-heading earn-heading"><div><h2>Care Fund Earn</h2>
      <p>Lend from your active wallet. Earnings begin after you approve a deposit and it confirms on Solana.</p></div>
      <button type="button" className="button secondary small-button" disabled={busy} onClick={() => run(async () => {
        setRefreshError("");
        if (review) await checkStatus(review);
        await load().catch(() => setRefreshError("Couldn’t refresh Earn balances. Try again shortly."));
      })}><RefreshCw size={15} /> Refresh Earn</button></div>
    <details className="card-notes"><summary>Risks and wallet control</summary>
      <p className="small muted">Atrial is not a bank. Funds are not insured. APY changes and may fall to zero. Jupiter Lend can lose principal through smart-contract, liquidity, oracle, governance or asset failures. Stablecoins can lose their peg. SOL can decline in price. Protocol liquidity can delay withdrawals. Only risk funds you can afford to lose.</p>
      <p className="small muted">You approve each transaction in your active wallet. Keep access to that wallet and its recovery method.</p>
    </details>
    {!draft && !review && issue}
    {refreshError && <p role="status" className="small muted">{refreshError}</p>}
    {!snapshot && !refreshError && <p role="status" className="small muted">Checking wallet balances and earning positions…</p>}
    {snapshot && !snapshot.flags.deposits && <p role="status" className="small muted">New Earn deposits are paused. Existing positions can be redeemed when the protocol has liquidity.</p>}
    {snapshot && <div className="earn-grid">{snapshot.positions.map((position) => {
      const { asset } = position;
      const pendingAuto = savingAuto?.asset === asset ? savingAuto : null;
      const pendingGoal = savingGoal?.asset === asset ? savingGoal : null;
      const selectedGoal = pendingGoal ? pendingGoal.goalId : position.goalId;
      const rate = recentApy(position.rate, checkedAt);
      const spendable = BigInt(position.walletAmount) + BigInt(position.wrappedSol ?? "0") > 0n;
      const canDeposit = !!rate && position.depositLimit !== null && position.depositLimit !== "0";
      const reviewAmount = canDeposit ? position.suggestion?.amount ??
        (position.auto && snapshot.flags.auto && asset !== "SOL" ? position.depositLimit : null) : null;
      const depositLabel = reviewAmount ? `Review ${format(reviewAmount, asset)} for Earn` :
        `${position.shares === "0" ? "Earn" : "Add"} ${asset}`;
      return <article className="list-card section-stack earn-asset" key={asset}>
        <div className="earn-asset-heading"><h3>{asset}</h3>
          {asset === "JUP" ? <p className="small muted">Earn unavailable</p> :
            <p className="earn-rate">{rate ? `${rate.variableApy.toFixed(2)}%` : "Unavailable"} <span>Variable APY</span></p>}
        </div>
        <dl className="earn-metrics small">
          <dt>Available wallet balance</dt><dd>{format(position.walletAmount, asset)}{position.wrappedSol && position.wrappedSol !== "0" ? " + " + displayAmount(position.wrappedSol, "SOL") + " wrapped SOL" : ""}</dd>
          {asset !== "JUP" && <>
            <dt>Earning balance</dt><dd>{position.earningAmount === null ? "Unavailable" : format(position.earningAmount, asset)}
              {position.earningUsd !== null && <> · {estimatedMoney(position.earningUsd)} estimate</>}</dd>
            <dt>Earned so far</dt><dd>{position.earned ? format(position.earned.total, asset) : "Cost basis unavailable"}
              {position.earnedUsd !== null && <> · {estimatedMoney(position.earnedUsd)} estimate</>}</dd>
            {position.earned && <><dt>Recorded on-chain principal</dt><dd>{format(position.earned.principal, asset)}</dd></>}
          </>}
        </dl>
        {rate && <p className="small muted">{rate.includesRewards ? "Includes pool rewards." : "Lending yield."}{" "}Checked {timeFormat.format(new Date(rate.checkedAt))} UTC using Jupiter Lend on Solana.</p>}
        {asset === "SOL" && <p className="small muted">Yield is measured in SOL. The USD estimate varies with SOL’s price. Redemptions return wrapped SOL to this wallet.</p>}
        {asset !== "JUP" && position.optedIn && <>
          {goals.length > 0 || position.goalId ? <label className="field small"><span>Allocate this position to a goal</span>
            <select aria-label={"Allocate " + asset + " to a goal"} value={selectedGoal ?? ""} disabled={busy}
              onChange={(event) => setPreference(asset, { goalId: event.target.value || null })}>
              <option value="">Unallocated</option>{goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.name}</option>)}
              {selectedGoal && !goals.some((goal) => goal.id === selectedGoal) && <option value={selectedGoal}>Goal on another page</option>}
            </select>
          </label> : <Link className="text-link small" href="/care-fund?new=1">Create a savings goal <ArrowRight size={15} /></Link>}
          {pendingGoal && <p className="small muted" role="status">Saving goal allocation...</p>}
          {goalError?.asset === asset && <p className="form-message error-message" role="alert">{goalError.message}</p>}
          {(snapshot.flags.auto || position.auto) && <div className="earn-auto">
            <label className="earn-toggle"><input type="checkbox" checked={pendingAuto?.enabled ?? position.auto} disabled={busy || (!position.auto && !snapshot.flags.deposits)}
              aria-label={`${asset} Auto Earn approvals`} onChange={(event) => setPreference(asset, { auto: event.target.checked })} />
              <strong>Auto Earn approvals</strong></label>
            <p className="small muted" role="status">{pendingAuto ? "Saving Auto Earn preference…" :
              position.auto && (!snapshot.flags.auto || !snapshot.flags.deposits) ? "Auto Earn approvals are paused." :
              position.suggestion ? "New transfer ready to review." :
                position.auto ? "On. Care Fund checks for new transfers while this page is open." :
                  "Show new transfers for approval while this page is open."}</p>
          </div>}
        </>}
        <div className="wallet-controls">
          {asset !== "JUP" && snapshot.flags.deposits && (position.optedIn ? <button className="button primary small-button" type="button" disabled={!canDeposit || busy || locked}
            onClick={() => begin(position, "deposit", reviewAmount ?? undefined)}>{depositLabel}</button> :
            <button className="button primary small-button" type="button" disabled={busy} onClick={() => setPreference(asset)}>Opt in to {asset} Earn</button>)}
          {position.shares !== "0" && <>
            <button type="button" className="button secondary small-button" disabled={busy || locked || !position.maxRedeem || position.maxRedeem === "0"} onClick={() => begin(position, "withdraw")}>Withdraw {asset}</button>
            <button type="button" className="button secondary small-button" disabled={busy || locked || !position.maxRedeem || position.maxRedeem === "0"} onClick={() => begin(position, "redeem")}>Redeem all {asset}</button>
          </>}
          {snapshot.flags.sends && <button type="button" className="button secondary small-button" disabled={busy || locked || !spendable} onClick={() => begin(position, "send")}>Send {asset}</button>}
        </div>
        {snapshot.flags.deposits && position.optedIn && spendable && !canDeposit &&
          <p className="small muted">{position.depositLimit === null ? "The pool or fee quote is unavailable. Refresh Earn to try again." :
            asset === "SOL" ? "Check the deposit limit and keep native SOL for network fees and account rent." : "This position has reached its deposit limit."}</p>}
        {!spendable && asset !== "JUP" && <p className="small muted">No spendable {asset} in this wallet.</p>}
        {transactionAsset === asset && transactionDetails}
      </article>;
    })}</div>}
    {snapshot?.scanIncomplete && <p className="small muted" role="status">Incoming transfers could not be checked. Refresh Earn to retry.</p>}
    {!!snapshot?.deposits.length && <details className="card-notes"><summary>Recent incoming transfers</summary><ul className="small">
      {snapshot.deposits.map((item) => <li key={item.signature + item.asset}>{format(item.amount, item.asset)} ·{" "}
        <a className="text-link" href={explorer(item.signature)} target="_blank" rel="noreferrer">Finalized on Solana</a></li>)}
    </ul></details>}
  </section>;
}
