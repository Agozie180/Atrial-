"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";

export default function AppError({ retry }: { retry: () => void }) {
  return <main className="public-center">
    <h1>This page couldn’t load</h1>
    <p>Check your connection and try again.</p>
    <button type="button" className="button primary" onClick={retry}><RefreshCw size={17} /> Try again</button>
    <Link href="/" className="text-link">Atrial home</Link>
  </main>;
}
