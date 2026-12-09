export type WalletBrowseLink = { name: string; href: string };

const walletBrowsers = [
  { name: "Phantom", base: "https://phantom.com/ul/browse/" },
  { name: "Solflare", base: "https://solflare.com/ul/v1/browse/" },
];

export function walletBrowseLinks(siteUrl: string | undefined): WalletBrowseLink[] {
  if (!siteUrl || !URL.canParse(siteUrl)) return [];
  const site = new URL(siteUrl);
  if (site.protocol !== "https:") return [];
  const destination = encodeURIComponent(new URL("/care-fund", site.origin).href);
  const referrer = encodeURIComponent(site.origin);
  return walletBrowsers.map(({ name, base }) => ({ name, href: base + destination + "?ref=" + referrer }));
}
