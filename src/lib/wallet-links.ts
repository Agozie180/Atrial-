export type WalletBrowseLink = { name: string; href: string };

const walletBrowsers = [
  { name: "Phantom", base: "https://phantom.com/ul/browse/" },
  { name: "Solflare", base: "https://solflare.com/ul/v1/browse/" },
];

export function walletBrowseLinks(siteUrl: string | undefined, path = "/care-fund"): WalletBrowseLink[] {
  if (!siteUrl || !URL.canParse(siteUrl)) return [];
  const site = new URL(siteUrl);
  if (site.protocol !== "https:") return [];
  const target = new URL(path, site.origin);
  if (target.origin !== site.origin) return [];
  const destination = encodeURIComponent(target.href);
  const referrer = encodeURIComponent(site.origin);
  return walletBrowsers.map(({ name, base }) => ({ name, href: base + destination + "?ref=" + referrer }));
}
