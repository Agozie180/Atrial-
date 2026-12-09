"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function InboxRefresh() {
  const router = useRouter();
  useEffect(() => {
    let lastRefresh = Date.now();
    function refreshIfVisible() {
      if (document.visibilityState !== "visible" || Date.now() - lastRefresh < 55_000) return;
      lastRefresh = Date.now();
      router.refresh();
    }
    const timer = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [router]);
  return null;
}
