"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, LoaderCircle } from "lucide-react";
import { disablePush, enablePush, pushEnabled } from "@/lib/actions/notifications";
import type { ActionState } from "@/lib/action-state";

function serverKey(value: string) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
}

function deviceRequest<T>(operation: Promise<T>, timeout = 20_000) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new DOMException("Device request timed out", "TimeoutError")), timeout);
    void operation.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

async function prepareDevice() {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function usesKey(subscription: PushSubscription, key: Uint8Array) {
  const stored = subscription.options?.applicationServerKey;
  if (!stored) return true;
  const bytes = new Uint8Array(stored);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

function pushChangeError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "TimeoutError") return "The browser’s push service didn’t respond. Try again in a moment.";
    if (error.name === "AbortError" && error.message === "Registration failed - push service error" && "brave" in navigator) {
      return "Brave couldn’t register for push. Open brave://settings/privacy and check “Use Google services for push messaging”. " +
        "If it’s off, turn it on and restart Brave, then try Enable device push again.";
    }
  }
  return "Device settings or network access prevented this change. Try again.";
}

export function PushControl({ publicKey }: { publicKey?: string }) {
  const [status, setStatus] = useState<"checking" | "off" | "on" | "unsupported">("checking");
  const [message, setMessage] = useState<ActionState>({});
  const [pending, setPending] = useState(false);
  const device = useRef<ServiceWorkerRegistration | null>(null);
  useEffect(() => {
    let active = true;
    async function check(key: string) {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      const registration = await deviceRequest(prepareDevice());
      if (active) device.current = registration;
      const subscription = await registration.pushManager.getSubscription();
      return subscription && usesKey(subscription, serverKey(key)) && await pushEnabled(subscription.endpoint) ? "on" : "off";
    }
    if (publicKey) {
      check(publicKey).then((value) => { if (active) setStatus(value); }).catch(() => { if (active) setStatus("off"); });
    }
    return () => { active = false; };
  }, [publicKey]);
  if (!publicKey) return <p className="small muted">Device push is awaiting configuration. Your in-app reminders are still available.</p>;
  if (status === "unsupported") return <p className="small muted">This browser does not support Web Push. On iOS, open Atrial from the Home Screen.</p>;
  const enabled = status === "on";
  async function toggle() {
    if (!publicKey || pending) return;
    setPending(true);
    setMessage({});
    try {
      if (!enabled && Notification.permission !== "granted") {
        if (await Notification.requestPermission() !== "granted") {
          setMessage({ error: "Allow notifications in this browser’s site settings to enable push reminders." });
          return;
        }
      }
      const registration = device.current ?? await deviceRequest(prepareDevice());
      device.current = registration;
      let subscription = await registration.pushManager.getSubscription();
      if (enabled) {
        if (subscription) {
          const result = await disablePush(subscription.endpoint);
          setMessage(result);
          if (result.error) return;
          await subscription.unsubscribe().catch(() => false);
        }
        setStatus("off");
        return;
      }

      const applicationServerKey = serverKey(publicKey);
      if (subscription && !usesKey(subscription, applicationServerKey)) {
        const result = await disablePush(subscription.endpoint);
        if (result.error) {
          setMessage(result);
          return;
        }
        await subscription.unsubscribe();
        subscription = null;
      }
      const subscribe = () => deviceRequest(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }), 60_000);
      subscription ??= await subscribe();
      let result = await enablePush(subscription.toJSON());
      if (result.refreshSubscription) {
        await subscription.unsubscribe();
        subscription = await subscribe();
        result = await enablePush(subscription.toJSON());
      }
      if (result.refreshSubscription) await subscription.unsubscribe().catch(() => false);
      setMessage(result);
      if (!result.error) setStatus("on");
    } catch (error) {
      setMessage({ error: pushChangeError(error) });
    } finally {
      setPending(false);
    }
  }
  return <div className="push-control">
    <button type="button" className="button secondary small-button" disabled={pending || status === "checking"} onClick={toggle}>
      {pending || status === "checking" ? <LoaderCircle className="spin" size={16} /> : enabled ? <BellOff size={16} /> : <Bell size={16} />}
      {status === "checking" ? "Checking this device" : pending ? (enabled ? "Disabling device push…" : "Enabling device push…") :
        enabled ? "Disable device push" : "Enable device push"}
    </button>
    <span className="small muted">{enabled ? "Enabled on this device" : "Optional · generic lock-screen alerts"}</span>
    {message.error && <p role="alert" className="form-message error-message">{message.error}</p>}
    {message.message && <p role="status" className="form-message success-message">{message.message}</p>}
  </div>;
}
