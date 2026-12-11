const workspacePaths = new Set([
  "/dashboard", "/medications", "/appointments", "/tests", "/timeline", "/family",
  "/notifications", "/care-fund", "/settings",
]);

export function isWorkspacePath(path: string) {
  return workspacePaths.has(path);
}

export function safeNext(candidate: unknown, fallback = "/dashboard") {
  if (typeof candidate !== "string" || /\p{Cc}/u.test(candidate)) return fallback;
  const [pathname] = candidate.split(/[?#]/, 1);
  return isWorkspacePath(pathname) ||
    /^\/invite\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(candidate) ? candidate : fallback;
}

export function authLink(path: string, next: string) {
  return path + "?next=" + encodeURIComponent(safeNext(next));
}

export const activeProfileCookie = "atrial-profile";

export const internalAccountDomain = "accounts.atrial.invalid";

export function isInternalAccountEmail(address?: string | null) {
  return address?.toLowerCase().endsWith("@" + internalAccountDomain) ?? false;
}
