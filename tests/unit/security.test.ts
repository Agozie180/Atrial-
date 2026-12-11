import { describe, expect, it, vi } from "vitest";
import { safeNext } from "../../src/lib/auth-paths";
import { isPushEndpoint } from "../../src/lib/push-endpoint";
import { localEmailOrigin } from "../../src/lib/supabase/config";

describe("request validation", () => {
  it("accepts known internal login destinations", () => {
    expect(safeNext("/care-fund")).toBe("/care-fund");
    expect(safeNext("/appointments?new=1")).toBe("/appointments?new=1");
    expect(safeNext("/tests?view=history&page=2")).toBe("/tests?view=history&page=2");
    expect(safeNext("/care-fund/unknown?wallet=1")).toBe("/dashboard");
    expect(safeNext("//example.com")).toBe("/dashboard");
    expect(safeNext("/\\example.com")).toBe("/dashboard");
  });
  it("allows HTTPS endpoints from supported Web Push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/example")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/example")).toBe(true);
    expect(isPushEndpoint("https://example.com/subscription")).toBe(false);
    expect(isPushEndpoint("http://fcm.googleapis.com/fcm/send/example")).toBe(false);
  });

  it.each([
    ["development", "http://127.0.0.1:54321", "http://localhost:3000", "http://localhost:3000"],
    ["production", "http://127.0.0.1:54321", "http://localhost:3000", null],
    ["development", "https://project.supabase.co", "http://localhost:3000", null],
    ["development", "http://127.0.0.1:54321", "https://atrial.example.test", null],
  ] as const)("limits local email auth with %s, %s and %s", (mode, api, site, origin) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", api);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-test-key");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
    try { expect(localEmailOrigin()).toBe(origin); }
    finally { vi.unstubAllEnvs(); }
  });
});
