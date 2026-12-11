"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { StandardConnect, StandardDisconnect, StandardEvents, type StandardConnectFeature,
  type StandardDisconnectFeature, type StandardEventsFeature } from "@wallet-standard/features";
import { ArrowDownUp, ArrowRight, ExternalLink, Landmark, LoaderCircle, RefreshCw, Target, TrendingUp, Wallet as WalletIcon } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { GoalWithCare } from "@/lib/database.types";
import type { EarnSnapshot } from "@/lib/earn";
import { assets, estimatedMoney, expirePortfolioQuotes, goalCoverage, historicalGoalCoverage, historyWindow, mainnetChain, maxHistoryDays, money, nextQuoteExpiry, percent, unitPrice,
  type Duration, type Holding, type Portfolio } from "@/lib/portfolio";
import { formatDay, formatWhen } from "@/lib/schedule";
import type { WalletBrowseLink } from "@/lib/wallet-links";
import { solanaAccounts, useStandardWallets } from "@/lib/wallet-standard";
import { EmptyState, IconTile } from "./ui";
import { ReceiveWallet } from "./receive-wallet";

type Connection = { wallet: Wallet; accounts: readonly WalletAccount[] };
type Result = { key: string; portfolio?: Portfolio; error?: string };
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact" });
const scientificUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "scientific", maximumSignificantDigits: 2 });
const quoteTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function chartMoney(value: number) {
  if (value > 0 && value < 1e-8) return scientificUsd.format(value);
  return value < 0.01 ? estimatedMoney(value) : compactUsd.format(value);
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
      {market?.price != null && <p className="small muted"><span className="fund-value">{unitPrice(market.price)}</span> per {asset.symbol}
        {market.change24h != null && <> · <span className="fund-value">{percent(market.change24h)}</span> (24h)</>}</p>}
    </div>
    <div className="row-meta">
      <strong>{valueUsd == null ? "Price unavailable" : estimatedMoney(valueUsd)}</strong>
      {market?.updatedAt && <time dateTime={market.updatedAt}>{new Date(market.updatedAt).toISOString().slice(11, 16)} UTC</time>}
    </div>
  </li>;
}

function HistoricalChart({ portfolio, days, changeDays, pending }: {
  portfolio?: Portfolio;
  days: Duration;
  changeDays: (value: Duration) => void;
  pending: boolean;
}) {
  const history = portfolio ? historyWindow(portfolio.history, portfolio.asOf, days) : [];
  const series = history.flatMap((point, index) => {
    const nextDay = new Date(point.day + "T00:00:00Z");
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const dayAfter = nextDay.toISOString().slice(0, 10);
    return index + 1 < history.length && dayAfter !== history[index + 1].day
      ? [point, { day: dayAfter, value: null }] : [point];
  }).map(({ day, value }) => ({ time: Date.parse(day + "T00:00:00Z"), value }));
  return <section className="panel chart-panel">
    <div className="panel-heading chart-heading">
      <div><h2>Portfolio market history</h2><p>Current holdings valued at CoinGecko’s daily USD prices.</p></div>
      <label className="field chart-range"><span className="sr-only">Chart range</span>
        <select value={days} onChange={(event) => changeDays(Number(event.currentTarget.value) as Duration)}>
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option>
        </select></label>
    </div>
    {pending ? <div className="skeleton chart-wrap" role="status"><span className="sr-only">Loading market history</span></div> :
      history.length >= 2 ? <>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={series} margin={{ top: 10, right: 10, left: 5, bottom: 3 }}>
              <defs><linearGradient id="portfolio-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--care-green)" stopOpacity={.19} /><stop offset="100%" stopColor="var(--care-green)" stopOpacity={.02} />
              </linearGradient></defs>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} minTickGap={20}
                tickLine={false} axisLine={false} tick={{ fill: "var(--ink)" }}
                tickFormatter={(time: number) => formatDay(new Date(time).toISOString().slice(0, 10), { day: "numeric", month: "short" })} />
              <YAxis width="auto" tickLine={false} axisLine={false} tick={{ fill: "var(--ink)" }} tickFormatter={chartMoney} />
              <Tooltip formatter={(value) => [estimatedMoney(Number(value)), "Estimated value"]}
                labelFormatter={(time) => formatDay(new Date(Number(time)).toISOString().slice(0, 10))}
                itemStyle={{ color: "var(--ink)" }} />
              <Area type="linear" dataKey="value" name="Estimated value" stroke="var(--care-green)" strokeWidth={2.3}
                fill="url(#portfolio-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <details className="chart-data"><summary className="text-link">View chart data</summary>
          <table><caption className="sr-only">Current holdings valued at historical prices in USD</caption>
            <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Estimated value</th></tr></thead>
            <tbody>{[...history].reverse().map(({ day, value }) => <tr key={day}><td>{formatDay(day)}</td><td>{estimatedMoney(value)}</td></tr>)}</tbody>
          </table>
        </details>
      </> : <EmptyState icon={TrendingUp}
        title={portfolio?.historyStatus === "empty" ? "No supported assets to chart" : "Market history unavailable"}
        text={portfolio?.historyStatus === "empty" ? "Historical estimates appear when the wallet holds a supported token." :
          "Check again when market data is available for all your supported holdings."} />}
    {history.length >= 2 && !pending && <CoinGeckoCredit />}
  </section>;
}

function Goals({ goals, portfolio, days, connected, pending, earn }: {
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
          </div>}
        </article>;
      })}
      {portfolio && goals.length > 1 && <p className="small muted section-gap">The same wallet estimate is compared with each goal individually.</p>}
      {portfolio && portfolio.holdings.length > 0 && (portfolio.estimatedUsd !== null || history.length >= 2) && <CoinGeckoCredit />}
    </> : <EmptyState icon={Target} title="No savings goals" text="Set an amount for an upcoming healthcare expense."
      action={<Link href="/care-fund?new=1" className="text-link">Create a goal <ArrowRight size={15} /></Link>} />}
  </section>;
}

export function CareFund({ goals, browseLinks, embeddedAddress, earn }: {
  goals: GoalWithCare[];
  browseLinks: WalletBrowseLink[];
  embeddedAddress?: string | null;
  earn?: EarnSnapshot | null;
}) {
  const registry = useStandardWallets();
  const wallets = registry.filter((wallet) => wallet.chains.includes(mainnetChain) && wallet.features[StandardConnect]);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [selectedEmbedded, setSelectedEmbedded] = useState<string | null>(null);
  const [walletMessage, setWalletMessage] = useState("");
  const [busyWallet, setBusyWallet] = useState<string | null>(null);
  const [days, setDays] = useState<Duration>(30);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const wallet = connection?.wallet;
  const accounts = wallet && registry.includes(wallet) ? connection.accounts : [];
  const account = accounts.find(({ address }) => address === selectedAddress) ?? accounts[0];
  const usesEmbedded = Boolean(embeddedAddress && selectedEmbedded === embeddedAddress);
  const address = usesEmbedded ? embeddedAddress : account?.address;
  const walletAmounts = usesEmbedded ? earn?.positions.map(({ walletAmount, wrappedSol }) => walletAmount + "/" + (wrappedSol ?? "")).join(",") : "";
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
    if (!wallet) return;
    const events = wallet.features[StandardEvents] as StandardEventsFeature[typeof StandardEvents] | undefined;
    return events?.on("change", ({ accounts }) => {
      if (!accounts) return;
      const updated = solanaAccounts(accounts);
      setConnection((current) => {
        if (current?.wallet !== wallet) return current;
        return updated.length ? { wallet, accounts: updated } : null;
      });
    });
  }, [wallet]);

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

  async function connect(next: Wallet) {
    setWalletMessage("");
    setBusyWallet(next.name);
    try {
      const feature = next.features[StandardConnect] as StandardConnectFeature[typeof StandardConnect];
      const response = await feature.connect();
      const accounts = solanaAccounts(response.accounts);
      if (!accounts.length) {
        setWalletMessage("Select a Solana mainnet account in your wallet.");
        return;
      }
      setConnection({ wallet: next, accounts });
      setSelectedEmbedded(null);
      setSelectedAddress(accounts[0].address);
      setVersion((value) => value + 1);
    } catch {
      setWalletMessage("The wallet connection was declined or is unavailable. Unlock your wallet and try again.");
    } finally {
      setBusyWallet(null);
    }
  }

  async function disconnect() {
    setConnection(null);
    setSelectedAddress("");
    setSelectedEmbedded(null);
    setResult(null);
    if (!wallet) return;
    setBusyWallet(wallet.name);
    const feature = wallet.features[StandardDisconnect] as StandardDisconnectFeature[typeof StandardDisconnect] | undefined;
    try {
      await feature?.disconnect();
      setWalletMessage("");
    } catch {
      setWalletMessage("The wallet session has been cleared in Atrial. You can also review connected apps in your wallet.");
    } finally {
      setBusyWallet(null);
    }
  }

  return <div className="fund-grid">
    <Goals goals={goals} portfolio={portfolio} days={days} pending={pending} connected={Boolean(address)} earn={earn} />
    <div className="section-stack">
      <section className="panel wallet-panel">
        <div className="panel-heading">
          <div className="card-top"><IconTile icon={WalletIcon} /><div><h2>Solana wallet comparison</h2>
            <p>Connect a wallet to see how much its supported assets could cover. The connection is optional and read-only.</p></div></div>
        </div>
        {address ? <div className="wallet-identity">
          <strong>{usesEmbedded ? "Atrial wallet" : wallet?.name}</strong><samp title={address}>{shortAddress(address)}</samp>
          {!usesEmbedded && account && accounts.length > 1 && <label className="field"><span className="sr-only">Wallet account</span>
            <select value={account.address} onChange={(event) => { setSelectedAddress(event.currentTarget.value); setVersion((value) => value + 1); }}>
              {accounts.map((item) => <option key={item.address} value={item.address}>{item.label ?? shortAddress(item.address)}</option>)}
            </select></label>}
          <button type="button" className="button secondary small-button" disabled={pending}
            onClick={() => setVersion((value) => value + 1)}><RefreshCw size={15} /> Refresh balances</button>
          <button type="button" className="button secondary small-button" onClick={disconnect}>Disconnect</button>
          <ReceiveWallet key={address} address={address} trackIncoming={usesEmbedded} onRefresh={usesEmbedded ? () => setVersion((value) => value + 1) : undefined} />
        </div> : <>
          {(embeddedAddress || wallets.length > 0) && <div className="wallet-controls">
          {embeddedAddress && <button className="button secondary wallet-option" type="button" disabled={busyWallet !== null}
            onClick={() => { setSelectedEmbedded(embeddedAddress); setWalletMessage(""); setVersion((value) => value + 1); }}>
            <WalletIcon size={17} /> Use Atrial wallet
          </button>}
          {embeddedAddress && <ReceiveWallet key={embeddedAddress} address={embeddedAddress} trackIncoming />}
          {wallets.map((option, index) => <button key={option.name + index} type="button" className="button secondary wallet-option"
            onClick={() => connect(option)} disabled={busyWallet !== null}>
            {busyWallet === option.name ? <LoaderCircle className="spin" size={17} /> : <WalletIcon size={17} />} Connect {option.name}
          </button>)}
          </div>}
          {embeddedAddress === null && <p className="small muted"><Link className="text-link" href="/settings">Sign in to your Atrial wallet in Settings</Link></p>}
          {browseLinks.length > 0 && <div className="wallet-controls wallet-mobile-links">
            {browseLinks.map(({ name, href }) => <a key={name} className="button secondary small-button" href={href} target="_blank" rel="noreferrer">
              Open in {name} <ExternalLink size={14} />
            </a>)}
          </div>}
          {!wallets.length && <>
          <p className="small muted">Connect from a wallet-enabled browser. Get <a className="text-link" href="https://phantom.com/download"
            target="_blank" rel="noreferrer">Phantom<ExternalLink size={12} /></a> or <a className="text-link" href="https://www.solflare.com/download/"
            target="_blank" rel="noreferrer">Solflare<ExternalLink size={12} /></a>.</p>
          </>}
        </>}
        {walletMessage && <p role="status" className="form-message error-message">{walletMessage}</p>}
        {activeResult?.error && <p role="alert" className="form-message error-message">{activeResult.error}</p>}
      </section>
      {address && <section className="panel">
        <div className="panel-heading"><div><h2>Estimated wallet value</h2><p>Supported holdings · USD</p></div>
          <IconTile icon={Landmark} /></div>
        {pending ? <div className="empty-state" role="status"><LoaderCircle className="spin" size={23} />Loading confirmed balances and market data…</div> :
          portfolio ? <>
            <p className="portfolio-value">{portfolio.estimatedUsd == null ? "Price incomplete" : estimatedMoney(portfolio.estimatedUsd)}</p>
            {portfolio.estimatedUsd == null && <p className="small muted">Priced subtotal <span className="fund-value">{estimatedMoney(portfolio.pricedSubtotalUsd)}</span>. Some market prices are missing or out of date.</p>}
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
    {address && <HistoricalChart portfolio={portfolio} days={days} changeDays={setDays} pending={pending} />}
  </div>;
}
