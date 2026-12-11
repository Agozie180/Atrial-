import { describe, expect, it } from "vitest";
import { safeNext } from "../../src/lib/auth-paths";
import { isPushEndpoint } from "../../src/lib/push-endpoint";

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
});
