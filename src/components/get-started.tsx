"use client";

import Link from "next/link";
import { HeartPulse, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";

export const GetStartedContext = createContext<(() => void) | null>(null);

export function GetStarted({ className = "button primary", icon }: { className?: string; icon?: ReactNode }) {
  const open = useContext(GetStartedContext);
  return <button type="button" className={className} aria-haspopup="dialog" onClick={open ?? undefined}>Get started{icon}</button>;
}

export function GetStartedDialog({ children, content, suspended = false, initialOpen = false }: {
  children: ReactNode;
  content: ReactNode;
  suspended?: boolean;
  initialOpen?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [requested, setRequested] = useState(initialOpen);
  const open = useCallback(() => setRequested(true), []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (requested && !suspended) {
      if (!element.matches(":modal")) {
        // The return screen is already visible in the server HTML.
        if (element.open) element.open = false;
        element.showModal();
      }
    } else if (element.open) {
      element.close();
    }
  }, [requested, suspended]);

  return <GetStartedContext.Provider value={open}>
    {children}
    <dialog className="get-started-dialog" ref={dialog} open={initialOpen} aria-labelledby={titleId}
      onCancel={() => setRequested(false)}>
      <header className="get-started-dialog-header">
        <span className="brand-mark" aria-hidden="true"><HeartPulse size={22} /></span>
        <button type="button" className="icon-button" aria-label="Close" onClick={() => setRequested(false)}><X size={19} aria-hidden="true" /></button>
      </header>
      <h2 id={titleId}>Continue to Atrial</h2>
      {content}
      <footer className="get-started-dialog-footer">
        <Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link>
      </footer>
    </dialog>
  </GetStartedContext.Provider>;
}
