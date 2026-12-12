"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ArrowDownToLine, Copy, RefreshCw } from "lucide-react";
import QRCode from "qrcode";
import type { Holding } from "@/lib/portfolio";
import { displayAmount, rawAmount, type EarnSnapshot, type EarnTransport } from "@/lib/earn";

type Balance = Pick<Holding, "asset" | "amount">;

export function ReceiveWallet({ address, onRefresh, trackIncoming = false, transport }: { address: string; onRefresh?: () => void; trackIncoming?: boolean; transport?: EarnTransport }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = useRef<Balance[]>(null);
  const [qr, setQr] = useState("");
  const [copy, setCopy] = useState("");
  const [balances, setBalances] = useState<Balance[] | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [incoming, setIncoming] = useState<EarnSnapshot["deposits"]>([]);

  async function refresh() {
    setBusy(true);
    setStatus("");
    if (trackIncoming && transport) void transport({ op: "snapshot", scan: true }).then((value) => {
      setIncoming((value as EarnSnapshot).deposits);
    }).catch(() => undefined);
    try {
      const response = await fetch("/api/care-fund/portfolio", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }), cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const data = await response.json() as { holdings: Balance[] };
      const increased = previous.current && data.holdings.filter(({ asset, amount }) =>
        (rawAmount(amount, asset.decimals) ?? 0n) > (rawAmount(previous.current?.find((entry) => entry.asset.id === asset.id)?.amount ?? "0", asset.decimals) ?? 0n));
      previous.current = data.holdings;
      setBalances(data.holdings);
      setStatus(increased?.length ? "Confirmed balance increased for " + increased.map(({ asset }) => asset.symbol).join(", ") + "." :
        "Confirmed balances checked.");
      onRefresh?.();
    } catch {
      setStatus("Couldn’t check confirmed balances. Try refreshing again.");
    } finally {
      setBusy(false);
    }
  }

  function open() {
    setCopy("");
    dialog.current?.showModal();
    if (!qr) void QRCode.toDataURL(address, { width: 184, margin: 3 }).then(setQr).catch(() => setQr("unavailable"));
    if (previous.current === null && !busy) void refresh();
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopy("Address copied.");
    } catch {
      setCopy("Copy failed. Select the full address and copy it manually.");
    }
  }

  return <>
    <button type="button" className="button secondary small-button" onClick={open}><ArrowDownToLine size={16} /> Receive</button>
    <dialog className="receive-dialog" ref={dialog} aria-label="Receive on Solana">
      <div className="panel-heading"><h2>Receive on Solana</h2><form method="dialog"><button className="button secondary small-button">Close</button></form></div>
      <div className="section-stack">
        <div><strong>Solana mainnet only</strong><p className="small muted">Send only SOL, USDC, USDT or JUP. Sending unsupported assets or using a different network may result in lost funds.</p></div>
        {qr && qr !== "unavailable" && <Image src={qr} unoptimized width={184} height={184} alt="QR code for the Solana wallet address" />}
        {qr === "unavailable" && <p className="small muted">QR code unavailable. Copy the address below.</p>}
        <p className="wallet-address"><span className="small muted">Full Solana address</span><samp className="wrap-content" tabIndex={0}>{address}</samp></p>
        <div className="wallet-controls">
          <button type="button" className="button primary small-button" onClick={copyAddress}><Copy size={15} /> Copy address</button>
          <button type="button" className="button secondary small-button" onClick={refresh} disabled={busy}><RefreshCw size={15} /> {busy ? "Checking balances…" : "Refresh confirmed balances"}</button>
        </div>
        {copy && <p className="small" role="status">{copy}</p>}
        {status && <p className="small" role="status">{status}</p>}
        {balances && <p className="small wrap-content">{balances.map(({ asset, amount }) => amount + " " + asset.symbol).join(" · ") || "No confirmed balance in supported assets."}</p>}
        {!!incoming.length && <ul className="small"><li><strong>Recent finalized incoming transfers</strong></li>
          {incoming.map(({ signature, asset, amount }) => <li key={signature + asset}>{displayAmount(amount, asset)} {asset} · <a className="text-link"
            href={"https://explorer.solana.com/tx/" + signature} target="_blank" rel="noreferrer">Solana Explorer</a></li>)}
        </ul>}
      </div>
    </dialog>
  </>;
}
