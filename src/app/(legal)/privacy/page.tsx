import type { Metadata } from "next";
import Link from "next/link";
import { Success, type QueryPage } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy" };

export default async function Privacy({ searchParams }: QueryPage) {
  const deleted = (await searchParams).account === "deleted";
  return <>
    <h1>Privacy</h1>
    <Success>{deleted ? "Your Atrial account was deleted." : null}</Success>
    <section><h2>What Atrial stores</h2>
      <p>Atrial stores the information you enter about medications, appointments, tests, health notes, care profiles, caregivers and savings goals in Supabase. Supabase checks account and profile permissions on database requests. Privy handles sign-in and the embedded wallet. Google or X processes sign-in when you choose that service. When Google provides a profile photo, Atrial saves its URL to display it in your workspace.</p></section>
    <section><h2>Sharing and reminders</h2>
      <p>Profile owners create single-use invitation links for a specific email address. The recipient needs that verified email to accept the invitation and access the shared profile. Owners can remove access and caregivers can leave a shared profile. A caregiver may have seen or saved information before access was removed. Optional device notifications use your browser’s push service and show a generic alert. Details appear in your signed-in inbox.</p></section>
    <section><h2>Wallet data</h2>
      <p>Solana RPC providers receive the public addresses used to look up balances and the signed transactions you approve. Earn records attach the public address, transaction signature, assets and allocation to your Atrial account. CoinGecko receives the asset queries used for USD estimates. Solana addresses, transfers and protocol transactions are public on-chain.</p></section>
    <section><h2>Export, deletion and retention</h2>
      <p>Settings offers a JSON export of your account and owned records, caregiver permissions and Care Fund activity. Health records owned by another account are excluded from your export.</p>
      <p>Deleting the Atrial account removes it and its dependent records from the active Atrial database. Shared records owned by other accounts, provider-held data and public blockchain history may remain. Backups and infrastructure logs follow the provider’s retention settings. Privy sign-in, wallet access and on-chain funds are handled separately. Signing in again can create a new, empty Atrial workspace.</p>
      <div className="wallet-controls"><Link href="/settings" className="text-link">Open Settings</Link><Link href="/contact" className="text-link">Contact the maintainer</Link></div></section>
  </>;
}
