"use client";

import { useCallback, useRef, useState } from "react";
import { EarnPanel, type EarnTransport } from "./earn-panel";
import { assetInfo, earnAssets, rawAmount, type EarnPosition, type EarnReview, type EarnSnapshot } from "@/lib/earn";

const goal = { id: "demo-eye-exam", name: "Eye exam" };

function demoPositions(): EarnPosition[] {
  return earnAssets.map((asset) => ({ asset, walletAmount: asset === "USDC" ? "35000000" : "0",
    depositLimit: null,
    earningAmount: asset === "USDC" ? "10000000" : asset === "JUP" ? null : "0", earningUsd: asset === "USDC" ? 10 : null,
    shares: asset === "USDC" ? "10000000" : "0", earned: asset === "USDC" ? {
      principal: "9900000", realised: "0", unrealised: "100000", total: "100000",
    } : null, earnedUsd: asset === "USDC" ? 0.1 : null, maxRedeem: asset === "USDC" ? "10000000" : "0", rate: null,
    optedIn: false, auto: false, suggestion: null, goalId: asset === "USDC" ? goal.id : null }));
}

export function DemoEarn() {
  const state = useRef({ positions: demoPositions(), latest: null as EarnReview | null, checks: 0 });
  const fail = useRef(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const transport: EarnTransport = useCallback(async (command) => {
    const data = state.current;
    const item = "asset" in command ? data.positions.find((position) => position.asset === command.asset) : undefined;
    if (command.op === "snapshot") {
      const asOf = new Date().toISOString();
      return { flags: { deposits: true, auto: true, sends: false }, latest: data.latest,
        asOf, scanIncomplete: false, deposits: [], positions: data.positions.map((position) => ({ ...position,
          depositLimit: position.asset === "JUP" ? null : position.walletAmount,
          rate: position.asset === "JUP" ? null : { checkedAt: asOf, includesRewards: false, variableApy: 3 },
        })) } satisfies EarnSnapshot;
    }
    if (command.op === "preference" && item) {
      item.optedIn = true;
      if (command.auto !== undefined) item.auto = command.auto;
      if (command.goalId !== undefined) item.goalId = command.goalId;
      return { ok: true };
    }
    if (command.op === "prepare" && item) {
      const amount = command.action === "redeem" ? BigInt(item.shares) : rawAmount(command.amount ?? "", assetInfo(item.asset).decimals);
      if (!amount || amount > BigInt(command.action === "deposit" ? item.walletAmount : item.shares)) throw new Error("Choose an amount within the simulated balance.");
      data.latest = { id: command.id, action: command.action, asset: item.asset, status: "prepared", destination: "demo",
        expectedAssets: amount.toString(), expectedShares: amount.toString(), minimumSol: "5000", feeLamports: "5000",
        signature: null, failure: null, wire: "simulated approval", wrappedSol: false };
      return data.latest;
    }
    if (!data.latest) throw new Error("Choose a simulated Earn activity first.");
    if (command.op === "submit" && data.latest.status === "prepared") {
      data.latest = { ...data.latest, status: "pending", wire: null };
      data.checks = 0;
    }
    if (command.op === "cancel" && data.latest.status === "prepared") data.latest = { ...data.latest, status: "cancelled", wire: null };
    if (command.op === "status" && data.latest.status === "pending" && ++data.checks >= 4) {
      const position = data.positions.find((entry) => entry.asset === data.latest?.asset);
      if (fail.current) {
        data.latest = { ...data.latest, status: "failed", failure: "chain-rejected" };
        fail.current = false;
        setSimulateFailure(false);
      } else if (position) {
        const value = BigInt(data.latest.expectedAssets) * (data.latest.action === "deposit" ? 1n : -1n);
        position.walletAmount = (BigInt(position.walletAmount) - value).toString();
        position.shares = (BigInt(position.shares) + value).toString();
        position.earningAmount = position.shares;
        position.maxRedeem = position.shares;
        position.earningUsd = Number(position.shares) / 1e6;
        position.earned = { principal: (BigInt(position.shares) >= 100000n ? BigInt(position.shares) - 100000n : 0n).toString(),
          realised: "0", unrealised: "100000", total: "100000" };
        data.latest = { ...data.latest, status: "confirmed" };
      }
    }
    return data.latest;
  }, []);

  return <div className="section-stack">
    <label className="small"><input type="checkbox" checked={simulateFailure} onChange={(event) => {
      fail.current = event.target.checked;
      setSimulateFailure(event.target.checked);
    }} /> Simulate a failed transaction on the next approval</label>
    <EarnPanel demo goals={[goal]} sign={async () => "simulated signature"} transport={transport} />
  </div>;
}
