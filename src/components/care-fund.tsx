"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDownUp, ArrowRight, ExternalLink, Landmark, LoaderCircle, RefreshCw, Target, TrendingUp, Wallet as WalletIcon } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { GoalWithCare } from "@/lib/database.types";
import type { EarnSnapshot, EarnTransport } from "@/lib/earn";
import { assets, estimatedMoney, expirePortfolioQuotes, goalCoverage, historicalGoalCoverage, historyWindow, maxHistoryDays, money, nextQuoteExpiry, percent,
  type Duration, type Holding, type Portfolio } from "@/lib/portfolio";
import { formatDay, formatWhen } from "@/lib/schedule";
import { useConnectedSolanaAddresses } from "@/lib/wallet-standard";
import { EmptyState, IconTile } from "./ui";
import { ReceiveWallet } from "./receive-wallet";

type Result = { key: string; portfolio?: Portfolio; error?: string };
const portfolioUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 8 });
const quoteUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 20 });
const tinyUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: 8 });
const quoteTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function portfolioMoney(value: number) {
  return value > 0 && value < 0.0001 ? tinyUsd.format(value) : portfolioUsd.format(value);
}

function CoinGeckoCredit() {
  return <p className="attribution"><a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">
    Data provided by CoinGecko <ExternalLink size={12} className="inline" />
  </a></p>;
}

function shortAddress(address: string) {
  return address.slice(0, 7) + "…" + address.slice(-6);
}

function HoldingRow({ holding }: { holding: Holding }) {
  const { asset, amount, market, valueUsd } = holding;
  return <li className="holding">
    <span aria-hidden="true" className="icon-tile token-symbol">{asset.symbol}</span>
    <div className="row-copy">
      <h3 className="small">{market?.name ?? asset.name}</h3>
      <p className="small wrap-content">{amount} {asset.symbol}</p>
      {market?.price != null && valueUsd != null && <p className="small muted wrap-content"><span className="fund-value">{quoteUsd.format(market.price)}</span> per {asset.symbol}
        {market.change24h != null && <> · <span className="fund-value">{percent(market.change24h)}</span> (24h)</>}</p>}
    </div>
    <div className="row-meta">
      <strong>{valueUsd == null ? "Price unavailable" : portfolioMoney(valueUsd)}</strong>
      {market?.updatedAt && <time dateTime={market.updatedAt}>{new Date(market.updatedAt).toISOString().slice(11, 16)} UTC</time>}
    </div>
  </li>;
}

function HistoricalChart({ portfolio, days, changeDays, pending, goals, goalId, chooseGoal }: {
  goals: GoalWithCare[];
  goalId?: string;
  chooseGoal: (id: string) => void;
  portfolio?: Portfolio;
  days: Duration;
  changeDays: (value: Duration) => void;
  pending: boolean;
}) {
  const [expandedGoal, setExpandedGoal] = useState<string>();
  const history = portfolio ? historyWindow(portfolio.history, portfolio.asOf, days) : [];
  const goal = goals.find(({ id }) => id === goalId) ?? goals[0];
  const comparison = goal && historicalGoalCoverage(history, goal.target_usd);
  const values = history.map(({ value }) => value);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const spread = high - low || high * 0.01 || 0.01;
  // A distant goal can flatten real price movements into a single row of pixels.
  const target = comparison ? goal.target_usd : undefined;
  const distant = target !== undefined && Math.max(high, target) - Math.min(low, target) > 10 * spread;
  const showTarget = target !== undefined && (!distant || expandedGoal === goal.id);
  const floor = showTarget ? Math.min(low, target) : low;
  const ceiling = showTarget ? Math.max(high, target) : high;
  const padding = (ceiling - floor || spread) * 0.1;
  const tickDigits = Math.max(0, Math.min(15, 2 - Math.floor(Math.log10(padding))));
  const tickUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: tickDigits });
  const series = history.flatMap((point, index) => {
    const nextDay = new Date(point.day + "T00:00:00Z");
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const dayAfter = nextDay.toISOString().slice(0, 10);
    return index + 1 < history.length && dayAfter !== history[index + 1].day
      ? [point, { day: dayAfter, value: null }] : [point];
  }).map(({ day, value }) => ({ time: Date.parse(day + "T00:00:00Z"), value }));
  return <section className="panel chart-panel scroll-mt-24" id="care-history" tabIndex={-1}>
    <div className="panel-heading chart-heading">
      <div><h2>Portfolio market history</h2><p>Today’s holdings at CoinGecko’s 00:00 UTC prices for each completed day.</p></div>
      {comparison && !pending && goals.length > 1 && <label className="field w-full max-w-64"><span className="sr-only">Compare care cost</span>
        <select value={goal.id} onChange={(event) => chooseGoal(event.currentTarget.value)}>
          {goals.map((item) => <option key={item.id} value={item.id}>{item.name} ({money(item.target_usd)})</option>)}
        </select></label>}
      <label className="field chart-range"><span className="sr-only">Chart range</span>
        <select value={days} onChange={(event) => { setExpandedGoal(undefined); changeDays(Number(event.currentTarget.value) as Duration); }}>
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option>
        </select></label>
    </div>
    {pending ? <div className="skeleton chart-wrap" role="status"><span className="sr-only">Loading market history</span></div> :
      history.length >= 2 ? <>
        {comparison && <div className="mb-3 wrap-content" aria-live="polite" aria-atomic="true">
          <p><strong>Would your wallet alone have covered {goal.name}?</strong></p>
          <p className="small"><strong className="text-(--care-green)">{comparison.coveredDays} of {comparison.pricedDays} days</strong> at or above the <strong>{money(goal.target_usd)}</strong> target.
            {comparison.largestGap > 0 && <> The most you would have been short was <strong>{comparison.largestGap < .01 ? "<$0.01" : money(comparison.largestGap)}</strong>.</>}
          </p>
          {comparison.pricedDays < days && <p className="small muted">Days without complete prices excluded: {days - comparison.pricedDays}.</p>}
          {distant && <label className="small mt-2 flex items-center gap-2">
            <input type="checkbox" checked={showTarget} onChange={(event) => setExpandedGoal(event.target.checked ? goal.id : undefined)} />
            Include the {money(goal.target_usd)} target on the chart
          </label>}
        </div>}
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={series} margin={{ top: 10, right: 10, left: 5, bottom: 3 }}>
              <defs><linearGradient id="portfolio-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--care-green)" stopOpacity={.19} /><stop offset="100%" stopColor="var(--care-green)" stopOpacity={.02} />
              </linearGradient></defs>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              {showTarget && <ReferenceLine y={target} stroke="var(--ink)" strokeDasharray="6 4" />}
              <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} minTickGap={20}
                tickLine={false} axisLine={false} tick={{ fill: "var(--ink)" }}
                tickFormatter={(time: number) => formatDay(new Date(time).toISOString().slice(0, 10), { day: "numeric", month: "short" })} />
              <YAxis width="auto" domain={[Math.max(0, floor - padding), ceiling + padding]} niceTicks="none"
                tickLine={false} axisLine={false} tick={{ fill: "var(--ink)" }} tickFormatter={(value) => tickUsd.format(value)} />
              <Tooltip formatter={(value) => [portfolioMoney(Number(value)), "Estimated value"]} contentStyle={{ maxWidth: 198, overflowWrap: "anywhere" }}
                labelFormatter={(time) => formatDay(new Date(Number(time)).toISOString().slice(0, 10))}
                itemStyle={{ color: "var(--ink)" }} />
              <Area type="linear" dataKey="value" name="Estimated value" stroke="var(--care-green)" strokeWidth={2.3} baseValue="dataMin"
                dot={history.length <= 7 || series.length > history.length ? { r: 2, fill: "var(--care-green)" } : false}
                fill="url(#portfolio-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {comparison && <p className="small muted">{showTarget && <><span aria-hidden="true" className="mr-2 inline-block w-6 align-middle border-t-2 border-dashed border-black" />Full cost of care. </>}The green line uses what’s in your wallet today at past prices. It doesn’t predict future prices or include recorded savings.</p>}
        <details className="chart-data"><summary className="text-link">View chart data</summary>
          <table className="tabular-nums"><caption className="sr-only">Current holdings valued at historical prices in USD</caption>
            <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Estimated value and CoinGecko unit prices</th></tr></thead>
            <tbody>{[...history].reverse().map(({ day, value, prices }) => <tr key={day}>
              <td>{formatDay(day)}</td><td className="wrap-content"><strong>{quoteUsd.format(value)}</strong>
                {portfolio?.holdings.map(({ asset }) => {
                  const price = prices?.[asset.id];
                  return price != null && <div className="muted" key={asset.id}>{asset.symbol} {quoteUsd.format(price)}</div>;
                })}
              </td></tr>)}</tbody>
          </table>
        </details>
      </> : <EmptyState icon={TrendingUp}
        title={portfolio?.historyStatus === "empty" ? "No supported assets to chart" : "Market history unavailable"}
        text={portfolio?.historyStatus === "empty" ? "Historical estimates appear when the wallet holds a supported token." :
          "Check again when market data is available for all your supported holdings."} />}
    {history.length >= 2 && !pending && <CoinGeckoCredit />}
  </section>;
}

function Goals({ goals, portfolio, days, connected, pending, earn, chooseGoal }: {
  chooseGoal: (id: string) => void;
  goals: GoalWithCare[];
  portfolio?: Portfolio;
  days: Duration;
  connected: boolean;
  pending: boolean;
  earn?: EarnSnapshot | null;
}) {
  const history = portfolio ? historyWindow(portfolio.history, portfolio.asOf, days) : [];
  const oldestPriceAt = portfolio?.oldestPriceAt;
  return <section className="panel">
    <div className="panel-heading"><div><h2>Savings goals</h2>
      <p>Set a target and record what you’ve put aside.</p>
      <p>Plan in dollars. You don’t need crypto to track savings.</p>
      {!goals.length && <p>A reminder tells you when a visit or refill is due. A goal shows how much you still need by then. For a $100 exam with $25 saved, that’s $75.</p>}
      {goals.length > 0 && oldestPriceAt && <p className="small">Oldest price update <time dateTime={oldestPriceAt}>{quoteTime.format(new Date(oldestPriceAt))} UTC</time></p>}
    </div></div>
    {goals.length ? <>
      {goals.map((goal) => {
        const coverage = goalCoverage(portfolio?.estimatedUsd ?? null, goal.target_usd);
        const percentCovered = coverage && (coverage.percent > 0 && coverage.percent < 0.1 ? "<0.1%" :
          coverage.remaining > 0 && coverage.percent >= 99.95 ? ">99.9%" : percent(coverage.percent));
        const care = goal.appointment ?? goal.test;
        const careTitle = goal.appointment?.purpose ?? goal.test?.name;
        const leftToSave = Math.max(0, goal.target_usd - goal.saved_usd);
        const historical = care ? historicalGoalCoverage(history, goal.target_usd) : null;
        const allocated = earn?.positions.filter((position) => position.goalId === goal.id) ?? [];
        const allocatedValue = allocated.every((position) => position.earningUsd !== null)
          ? allocated.reduce((total, position) => total + (position.earningUsd ?? 0), 0) : null;
        return <article className="goal-card" key={goal.id}>
          <div className="card-top">
            <div><h3>{goal.name}</h3><p className="small muted"><span className="fund-value">{money(goal.target_usd)}</span> target
              {goal.target_date && <> · {formatDay(goal.target_date)}</>}</p></div>
            <Link href={"/care-fund?edit=" + goal.id} className="button secondary small-button" aria-label={"Edit " + goal.name}>Edit</Link>
          </div>
          {care && <p className="small muted">{goal.appointment ? "Appointment" : "Medical test"}
            {careTitle !== goal.name && <> · {careTitle}</>} · <time dateTime={care.scheduled_at}>{formatWhen(care.scheduled_at, care.time_zone)}</time>
          </p>}
          <progress className="goal-progress" max={goal.target_usd} value={Math.min(goal.target_usd, goal.saved_usd)}
            aria-label={goal.name + " savings progress"} />
          <p className="small muted"><strong>{money(goal.saved_usd)} saved</strong> · {leftToSave > 0 ?
            <><span className="fund-value">{money(leftToSave)}</span> left to save</> : "Savings target reached"}</p>
          {!!allocated.length && <div className="goal-wallet">
            <p className="small"><strong>Allocated Earn coverage</strong></p>
            <p className="small muted">{allocatedValue === null ? "Current pricing or position values are incomplete." : <>
              <span className="fund-value">{estimatedMoney(allocatedValue)}</span> in assigned earning positions · <span className="fund-value">{percent(allocatedValue / goal.target_usd * 100)}</span> of target
            </>}</p>
            <p className="small muted">A position can be assigned to one goal. The estimate uses the position’s value before fees and liquidity limits.</p>
          </div>}
          {connected && <div className="goal-wallet">
            <p className="small"><strong>Wallet-only coverage</strong></p>
            {coverage ? <p className="small muted"><span className="fund-value">{percentCovered}</span> covered · {coverage.remaining === 0 ? "Target covered" :
              <><span className="fund-value">{coverage.remaining < .01 ? "<$0.01" : money(coverage.remaining)}</span> wallet-only shortfall</>}</p> :
              <p className="small muted">{pending ? "Getting the latest balance and prices…" :
                portfolio ? "Coverage needs a recent price for each supported holding." : "Wallet data is unavailable. Refresh balances to retry."}</p>}
            <p className="small muted">Compares the available wallet balance with the full target. Recorded savings and Earn positions are tracked separately.</p>
            {historical && <div className="goal-history">
              <p className="small"><strong>{historical.coveredDays} of {historical.pricedDays} priced days covered</strong></p>
              <p className="small muted">Current holdings at daily prices over the last {days} days.</p>
              {historical.largestGap > 0 && <p className="small muted">Largest wallet-only shortfall <span className="fund-value">{historical.largestGap < .01 ? "<$0.01" : money(historical.largestGap)}</span></p>}
            </div>}
            {history.length >= 2 && <a className="text-link small mt-2" href="#care-history" onClick={() => chooseGoal(goal.id)}>
              Compare past prices with this cost <ArrowRight size={15} />
            </a>}
          </div>}
        </article>;
      })}
      {portfolio && goals.length > 1 && <p className="small muted section-gap">The same wallet estimate is compared with each goal individually.</p>}
      {portfolio && portfolio.holdings.length > 0 && (portfolio.estimatedUsd !== null || history.length >= 2) && <CoinGeckoCredit />}
    </> : <EmptyState icon={Target} title="No savings goals" text="Set an amount for an upcoming healthcare expense."
      action={<Link href="/care-fund?new=1" className="text-link">Create a goal <ArrowRight size={15} /></Link>} />}
  </section>;
}

export function CareFund({ goals, address: activeAddress, earn, transport, onRefresh }: {
  goals: GoalWithCare[];
  address?: string | null;
  earn?: EarnSnapshot | null;
  transport?: EarnTransport;
  onRefresh?: () => void;
}) {
  const connected = useConnectedSolanaAddresses();
  // Legacy sessions may display an already connected wallet, without opening a second chooser.
  const address = activeAddress === undefined ? (connected.length === 1 ? connected[0] : null) : activeAddress;
  const [days, setDays] = useState<Duration>(30);
  const [goalId, chooseGoal] = useState<string>();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const walletAmounts = earn?.positions.map(({ walletAmount, wrappedSol }) => walletAmount + "/" + (wrappedSol ?? "")).join(",");
  const requestKey = address ? [address, version].join(":") : "";
  const activeResult = result?.key === requestKey ? result : null;
  const portfolio = activeResult?.portfolio;
  const pending = Boolean(requestKey && !activeResult);

  useEffect(() => {
    if (!portfolio) return;
    const expiresAt = nextQuoteExpiry(portfolio.holdings);
    if (expiresAt === null) return;
    let timer: number;

    const updateValuation = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      if (now < expiresAt) {
        timer = window.setTimeout(updateValuation, expiresAt - now);
        return;
      }
      setResult((current) => current?.portfolio === portfolio
        ? { ...current, portfolio: expirePortfolioQuotes(portfolio, now) } : current);
    };

    timer = window.setTimeout(updateValuation, Math.max(0, expiresAt - Date.now()));
    window.addEventListener("focus", updateValuation);
    document.addEventListener("visibilitychange", updateValuation);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", updateValuation);
      document.removeEventListener("visibilitychange", updateValuation);
    };
  }, [portfolio]);

  useEffect(() => {
    if (!address) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/care-fund/portfolio", {
          method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
          body: JSON.stringify({ address, days: maxHistoryDays }), cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(typeof error.error === "string" ? error.error : "Wallet data is temporarily unavailable.");
        }
        const portfolio = await response.json() as Portfolio;
        if (!controller.signal.aborted) setResult({ key: requestKey, portfolio });
      } catch (error) {
        if (!controller.signal.aborted) setResult((current) => current?.key === requestKey && current.portfolio ? current :
          { key: requestKey, error: error instanceof Error ? error.message : "Wallet data unavailable." });
      }
    }
    void load();
    return () => controller.abort();
    // Earn balance changes refresh the selected wallet while its last portfolio stays visible.
  }, [address, requestKey, walletAmounts]);

  return <div className="fund-grid">
    <Goals goals={goals} portfolio={portfolio} days={days} pending={pending} connected={Boolean(address)} earn={earn} chooseGoal={chooseGoal} />
    <div className="section-stack">
      <section className="panel wallet-panel">
        <div className="panel-heading">
          <div className="card-top"><IconTile icon={WalletIcon} /><div><h2>Your Solana wallet</h2>
            <p>Your active wallet’s supported assets and coverage for care costs.</p></div></div>
        </div>
        <p className="small muted mb-2">A wallet holds digital money. Its dollar value can change. Checking it here doesn’t set money aside or pay a bill.</p>
        {address ? <div className="wallet-identity">
          <samp title={address}>{shortAddress(address)}</samp>
          <button type="button" className="button secondary small-button" disabled={pending}
            onClick={() => { setVersion((value) => value + 1); onRefresh?.(); }}><RefreshCw size={15} /> Refresh balances</button>
          <ReceiveWallet key={address} address={address} transport={transport} trackIncoming={Boolean(transport)}
            onRefresh={() => { setVersion((value) => value + 1); onRefresh?.(); }} />
        </div> : <p className="small muted">No active Solana wallet. <Link className="text-link" href="/settings">Check your wallet in Settings</Link>.</p>}
        {activeResult?.error && <p role="alert" className="form-message error-message">{activeResult.error}</p>}
      </section>
      {address && <section className="panel">
        <div className="panel-heading"><div><h2>Estimated wallet value</h2><p>Supported holdings · USD</p></div>
          <IconTile icon={Landmark} /></div>
        {pending ? <div className="empty-state" role="status"><LoaderCircle className="spin" size={23} />Loading confirmed balances and market data…</div> :
          portfolio ? <>
            <p className="portfolio-value wrap-content">{portfolio.estimatedUsd == null ? "Price incomplete" : portfolioMoney(portfolio.estimatedUsd)}</p>
            {portfolio.estimatedUsd == null && <p className="small muted">Priced subtotal <span className="fund-value">{portfolioMoney(portfolio.pricedSubtotalUsd)}</span>. Some market prices are missing or out of date.</p>}
            <p className="small muted">Balances checked <time dateTime={portfolio.asOf}>{new Date(portfolio.asOf).toISOString().slice(11, 16)} UTC</time></p>
            {portfolio.holdings.length ? <ul className="holdings-list section-gap">{portfolio.holdings.map((holding) =>
              <HoldingRow key={holding.asset.id} holding={holding} />)}</ul> :
              <p className="small muted section-gap">This wallet has no balances in supported assets.</p>}
            {portfolio.holdings.some(({ market }) => market?.price != null) && <CoinGeckoCredit />}
          </> : <EmptyState icon={ArrowDownUp} title="Balances unavailable" text="Refresh your balance to retry the Solana request." />}
        <details className="card-notes"><summary>Supported assets</summary>
          <p className="small muted">SOL includes both native and wrapped SOL. Supported SPL tokens are matched by mint.</p>
          <ul className="asset-mints">{assets.map((asset) => <li key={asset.id} className="small">
            <a className="text-link" href={"https://explorer.solana.com/address/" + asset.mint} target="_blank" rel="noreferrer">{asset.symbol} mint <ExternalLink size={12} /></a>
            <samp className="muted wrap-content">{asset.mint}</samp>
          </li>)}</ul>
        </details>
      </section>}
    </div>
    {address && <HistoricalChart key={address} portfolio={portfolio} days={days} changeDays={setDays} pending={pending}
      goals={goals} goalId={goalId} chooseGoal={chooseGoal} />}
  </div>;
}
