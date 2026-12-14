"use client";

import { useState, type ReactNode } from "react";
import { money } from "@/lib/portfolio";
import { goalSchema } from "@/lib/validation";

export function SavingsPreview({ target, saved = 0, children }: {
  target?: number;
  saved?: number;
  children: ReactNode;
}) {
  const [cost, setCost] = useState(target);
  const [recorded, setRecorded] = useState<number | undefined>(saved);
  return <div className="inner-fields" onInput={({ target: input }) => {
    if (!(input instanceof HTMLInputElement)) return;
    const field = input.name;
    if (field !== "target_usd" && field !== "saved_usd") return;
    const result = goalSchema.shape[field].safeParse(input.value);
    input.setCustomValidity(result.success ? "" : result.error.issues[0].message);
    const amount = input.validity.valid ? result.data : undefined;
    if (field === "target_usd") setCost(amount);
    else setRecorded(amount);
  }}>
    {children}
    <div className="small wrap-content">
      <output className="block" aria-live="polite">
        {cost !== undefined && recorded !== undefined && <>
          <strong>{recorded >= cost ? "Savings target reached" : money(cost - recorded) + " left to save"}</strong>
          {" "}({money(cost)} cost, {money(recorded)} saved)
        </>}
      </output>
      <p className="muted">Saving this goal records your plan. No money moves.</p>
    </div>
  </div>;
}
