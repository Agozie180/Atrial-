"use client";

import { useRef, useState } from "react";
import { Copy } from "lucide-react";

export function CopyInvite({ invite }: { invite: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const path = "/invite/" + invite;
  return <>
    <div className="copy-row">
      <input ref={field} aria-label="Invitation link" readOnly defaultValue={path} onFocus={(event) => {
        event.currentTarget.value = window.location.origin + path;
        event.currentTarget.select();
      }} />
      <button type="button" className="button secondary small-button" onClick={async () => {
        const url = window.location.origin + path;
        try {
          await navigator.clipboard.writeText(url);
          setStatus("Invitation link copied.");
        } catch {
          field.current?.focus();
          field.current?.select();
          setStatus("Select and copy the invitation link.");
        }
      }}><Copy size={15} /> Copy link</button>
    </div>
    <span className="small muted" role="status">{status}</span>
  </>;
}
