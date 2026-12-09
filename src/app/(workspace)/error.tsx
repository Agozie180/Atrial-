"use client";

import { CircleAlert, RefreshCw } from "lucide-react";

export default function WorkspaceError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <section className="panel empty-state">
    <span className="icon-tile sand"><CircleAlert size={22} /></span>
    <h1>Your workspace couldn’t load</h1>
    <p>Check your connection, then try again.</p>
    <button className="button primary" onClick={retry}><RefreshCw size={17} /> Try again</button>
  </section>;
}
