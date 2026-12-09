"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { StandardConnect, StandardDisconnect, StandardEvents, type StandardConnectFeature,
  type StandardDisconnectFeature, type StandardEventsFeature } from "@wallet-standard/features";
import { ArrowDownUp, ArrowRight, ExternalLink, Landmark, LoaderCircle, LockKeyhole, RefreshCw, Target, TrendingUp, Wallet as WalletIcon } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Goal } from "@/lib/database.types";
import { assets, estimatedMoney, goalCoverage, historyWindow, isWalletAddress, mainnetChain, maxHistoryDays, money, percent, unitPrice,
  type Duration, type Holding, type Portfolio } from "@/lib/portfolio";
import { formatDay } from "@/lib/schedule";
import type { WalletBrowseLink } from "@/lib/wallet-links";
import { EmptyState, IconTile } from "./ui";

type Connection = { wallet: Wallet; accounts: readonly WalletAccount[] };
type Result = { key: string; portfolio?: Portfolio; error?: string };
const emptyWallets: readonly Wallet[] = [];
const getBrowserWallets = () => getWallets().get();
const getServerWallets = () => emptyWallets;
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact" });
const scientificUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "scientific", maximumSignificantDigits: 2 });

function chartMoney(value: number) {
  if (value > 0 && value < 1e-8) return scientificUsd.format(value);
  return value < 0.01 ? estimatedMoney(value) : compactUsd.format(value);
}

function subscribeWallets(callback: () => void) {
  const registry = getWallets();
  const stopRegister = registry.on("register", callback);
  const stopUnregister = registry.on("unregister", callback);
  return () => { stopRegister(); stopUnregister(); };
}

function solanaAccounts(accounts: readonly WalletAccount[]) {
  return accounts.filter((account) => account.chains.includes(mainnetChain) && isWalletAddress(account.address));
}

function shortAddress(address: string) {
  return address.slice(0, 7) + "…" + address.slice(-6);
}

function HoldingRow({ holding }: { holding: Holding }) {
  const { asset, amount, market, valueUsd } = holding;
  return <li className="holding">
    <span aria-hidden="true" className="icon-tile mint token-symbol">{asset.symbol}</span>
    <div className="row-copy">
      <h3 className="small">{market?.name ?? asset.name}</h3>
      <p className="small muted wrap-content">{amount} {asset.symbol}</p>
      {market?.price != null && <p className="small muted">{unitPrice(market.price)} per {asset.symbol}
        {market.change24h != null && <> · {percent(market.change24h)} (24h)</>}</p>}
    </div>
    <div className="row-meta">
      <strong>{valueUsd == null ? "Price unavailable" : estimatedMoney(valueUsd)}</strong>
      {market?.updatedAt && <time dateTime={market.updatedAt}>{new Date(market.updatedAt).toISOString().slice(11, 16)} UTC</time>}
    </div>
  </li>;
}

function HistoricalChart({ portfolio, days, changeDays, pending, connected }: {
  portfolio?: Portfolio;
  days: Duration;
  changeDays: (value: Duration) => void;
  pending: boolean;
  connected: boolean;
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
    <div className="panel-heading">
      <div><h2>Portfolio market history</h2><p>Current holdings valued at CoinGecko’s daily USD prices.</p></div>
      {connected && <label className="field chart-range"><span className="sr-only">Chart range</span>
        <select value={days} onChange={(event) => changeDays(Number(event.currentTarget.value) as Duration)}>
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option>
        </select></label>}
    </div>
    {pending ? <div className="skeleton chart-wrap" role="status"><span className="sr-only">Loading market history</span></div> :
      history.length >= 2 ? <>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={series} margin={{ top: 10, right: 10, left: 5, bottom: 3 }}>
              <defs><linearGradient id="portfolio-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b9b74" stopOpacity={.32} /><stop offset="100%" stopColor="#3b9b74" stopOpacity={.03} />
              </linearGradient></defs>
              <CartesianGrid stroke="#e1ede5" vertical={false} />
              <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} minTickGap={20}
                tickLine={false} axisLine={false} tick={{ fill: "#52665d" }}
                tickFormatter={(time: number) => formatDay(new Date(time).toISOString().slice(0, 10), { day: "numeric", month: "short" })} />
              <YAxis width="auto" tickLine={false} axisLine={false} tick={{ fill: "#52665d" }} tickFormatter={chartMoney} />
              <Tooltip formatter={(value) => [estimatedMoney(Number(value)), "Estimated value"]}
                labelFormatter={(time) => formatDay(new Date(Number(time)).toISOString().slice(0, 10))} />
              <Area type="linear" dataKey="value" name="Estimated value" stroke="#247656" strokeWidth={2.3}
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
        title={portfolio?.historyStatus === "empty" ? "No supported assets to chart" : connected ? "Market history unavailable" : "Connect a wallet to view market history"}
        text={portfolio?.historyStatus === "empty" ? "Historical estimates appear when the wallet holds a supported token." :
          connected ? "Check again when market data is available for all your supported holdings." : "You can create savings goals with or without a wallet."} />}
    <p className="attribution"><a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data provided by CoinGecko <ExternalLink size={12} className="inline" /></a></p>
  </section>;
}

function Goals({ goals, portfolio, connected, pending }: { goals: Goal[]; portfolio?: Portfolio; connected: boolean; pending: boolean }) {
  return <section className="panel">
    <div className="panel-heading"><div><h2>Savings goals</h2><p>Track how much of each target your supported assets could cover.</p></div></div>
    {goals.length ? <>
      {goals.map((goal) => {
        const coverage = goalCoverage(portfolio?.estimatedUsd ?? null, goal.target_usd);
        const percentCovered = coverage && (coverage.percent > 0 && coverage.percent < 0.1 ? "<0.1%" : percent(coverage.percent));
        return <article className="goal-card" key={goal.id}>
          <div className="card-top">
            <div><h3>{goal.name}</h3><p className="small muted">{money(goal.target_usd)} target
              {goal.target_date && <> · {formatDay(goal.target_date)}</>}</p></div>
            <Link href={"/care-fund?edit=" + goal.id} className="button secondary small-button" aria-label={"Edit " + goal.name}>Edit</Link>
          </div>
          {coverage ? <>
            <progress className="goal-progress" max={100} value={Math.min(100, coverage.percent)} aria-label={goal.name + " coverage"} />
            <p className="small muted"><strong>{percentCovered} covered</strong> · {coverage.remaining === 0 ? "Goal covered" : money(coverage.remaining) + " remaining"}</p>
          </> : <p className="small muted">{pending ? "Getting the latest balance and prices…" :
            connected ? "Coverage awaits a price for every supported holding." : "Connect a wallet to calculate coverage."}</p>}
        </article>;
      })}
      {goals.length > 1 && <p className="small muted section-gap">The same portfolio estimate is compared with each goal individually.</p>}
    </> : <EmptyState icon={Target} title="No savings goals" text="Set an amount for an upcoming healthcare expense."
      action={<Link href="/care-fund?new=1" className="text-link">Create a goal <ArrowRight size={15} /></Link>} />}
  </section>;
}

export function CareFund({ goals, browseLinks, embeddedAddress }: {
  goals: Goal[];
  browseLinks: WalletBrowseLink[];
  embeddedAddress?: string | null;
}) {
  const registry = useSyncExternalStore(subscribeWallets, getBrowserWallets, getServerWallets);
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
  const requestKey = address ? [address, version].join(":") : "";
  const activeResult = result?.key === requestKey ? result : null;
  const portfolio = activeResult?.portfolio;
  const pending = Boolean(requestKey && !activeResult);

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
        if (!controller.signal.aborted) setResult({ key: requestKey, error: error instanceof Error ? error.message : "Wallet data unavailable." });
      }
    }
    void load();
    return () => controller.abort();
  }, [address, requestKey]);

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
    <section className="panel wallet-panel">
      <div className="panel-heading">
        <div className="card-top"><IconTile icon={WalletIcon} /><div><h2>Solana wallet</h2>
          <p>Optional, read-only connection. Your wallet approves access to its public address.</p></div></div>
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
      </div> : <>
        {(embeddedAddress || wallets.length > 0) && <div className="wallet-controls">
        {embeddedAddress && <button className="button primary wallet-option" type="button" disabled={busyWallet !== null}
          onClick={() => { setSelectedEmbedded(embeddedAddress); setWalletMessage(""); setVersion((value) => value + 1); }}>
          <WalletIcon size={17} /> Use Atrial wallet
        </button>}
        {wallets.map((option, index) => <button key={option.name + index} type="button" className="button primary wallet-option"
          onClick={() => connect(option)} disabled={busyWallet !== null}>
          {busyWallet === option.name ? <LoaderCircle className="spin" size={17} /> : <WalletIcon size={17} />} Connect {option.name}
        </button>)}
        </div>}
        {embeddedAddress === null && <p className="small muted"><Link className="text-link" href="/settings">Sign in to your Atrial wallet in Settings</Link></p>}
        {!embeddedAddress && !wallets.length && <>
        {browseLinks.length > 0 && <div className="wallet-controls wallet-mobile-links">
          {browseLinks.map(({ name, href }) => <a key={name} className="button secondary small-button" href={href}>
            Open in {name} <ExternalLink size={14} />
          </a>)}
        </div>}
        <p className="small muted">Connect from a wallet-enabled browser. Get <a className="text-link" href="https://phantom.com/download"
          target="_blank" rel="noreferrer">Phantom<ExternalLink size={12} /></a> or <a className="text-link" href="https://www.solflare.com/download/"
          target="_blank" rel="noreferrer">Solflare<ExternalLink size={12} /></a>.</p>
        </>}
      </>}
      {walletMessage && <p role="status" className="form-message error-message">{walletMessage}</p>}
      {activeResult?.error && <p role="alert" className="form-message error-message">{activeResult.error}</p>}
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>Estimated wallet value</h2><p>Supported holdings · USD</p></div>
        <IconTile icon={Landmark} tone="sky" /></div>
      {pending ? <div className="empty-state" role="status"><LoaderCircle className="spin" size={23} />Loading confirmed balances and market data…</div> :
        portfolio ? <>
          <p className="portfolio-value">{portfolio.estimatedUsd == null ? "Price incomplete" : estimatedMoney(portfolio.estimatedUsd)}</p>
          {portfolio.estimatedUsd == null && <p className="small muted">Priced subtotal {estimatedMoney(portfolio.pricedSubtotalUsd)}. Some market prices are unavailable.</p>}
          <p className="small muted">Balances checked <time dateTime={portfolio.asOf}>{new Date(portfolio.asOf).toISOString().slice(11, 16)} UTC</time></p>
          {portfolio.holdings.length ? <ul className="holdings-list section-gap">{portfolio.holdings.map((holding) =>
            <HoldingRow key={holding.asset.id} holding={holding} />)}</ul> :
            <p className="small muted section-gap">This wallet has no balances in supported assets.</p>}
        </> : <EmptyState icon={address ? ArrowDownUp : LockKeyhole} title={address ? "Balances unavailable" : "No wallet connected"}
          text={address ? "Refresh your balance to retry the Solana request." : "Connect a Solana wallet to see its actual supported balances and current market value."} />}
      <details className="card-notes"><summary>Supported assets</summary>
        <p className="small muted">SOL includes both native and wrapped SOL. Supported SPL tokens are matched by mint.</p>
        <ul>{assets.map((asset) => <li key={asset.id} className="small wrap-content">
          <a className="text-link" href={"https://explorer.solana.com/address/" + asset.mint} target="_blank" rel="noreferrer">{asset.symbol} mint <ExternalLink size={12} /></a>
          {" "}<span className="muted">{asset.mint}</span>
        </li>)}</ul>
      </details>
    </section>
    <Goals goals={goals} portfolio={portfolio} pending={pending} connected={Boolean(address)} />
    <HistoricalChart portfolio={portfolio} days={days} changeDays={setDays} pending={pending} connected={Boolean(address)} />
  </div>;
}
