import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms" };

export default function Terms() {
  return <>
    <h1>Terms</h1>
    <section><h2>Using Atrial</h2><p>Atrial is a hackathon tool for organising care and planning expenses. Health entries and reminders are for your own records. For medical advice, use a qualified healthcare professional. Keep a separate reminder for time-critical care.</p></section>
    <section><h2>Sharing care</h2><p>Only enter another person’s health information when you have permission to do so. Share access with caregivers you trust. The owner of a dependant profile can remove a caregiver’s access in Family care.</p></section>
    <section><h2>Wallet and Earn</h2><p>Atrial is not a bank and balances are not insured. Wallet activity runs on Solana mainnet. You are responsible for confirming the address, network, asset and amount before signing. When Earn is available, yields vary, principal can lose value and redemption depends on the protocol and its liquidity. USD estimates use market quotes and can change.</p>
      <p>Privy provides the embedded wallet and recovery options. Keep your sign-in and wallet recovery methods accessible before adding funds. The public demo uses sample data and simulated approvals.</p></section>
    <section><h2>Questions</h2><p>Contact the maintainer if you need help with the app or its data controls.</p><Link className="text-link" href="/contact">Contact Atrial</Link></section>
  </>;
}
