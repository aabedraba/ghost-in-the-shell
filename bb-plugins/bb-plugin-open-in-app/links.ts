export type Platform = 'mac' | 'windows' | 'other';

export type AppLink = { app: string; scheme: string; url: string };

type Rule = {
  app: string;
  scheme: string;
  platforms: readonly Platform[];
  toAppUrl: (url: URL) => string | null;
};

const LINEAR_PAGE = /^(?:\/[^/]+)?\/(?:issue|project|initiative|document|view|team)\/[^/]+/;

const RULES: readonly Rule[] = [
  {
    app: 'Linear',
    scheme: 'linear',
    platforms: ['mac', 'windows'],
    toAppUrl: (url) =>
      url.host === 'linear.app' && LINEAR_PAGE.test(url.pathname)
        ? `linear://linear.app${url.pathname}${url.search}${url.hash}`
        : null,
  },
];

export function appLinkFor(href: string, platform: Platform): AppLink | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  for (const { app, scheme, platforms, toAppUrl } of RULES) {
    const appUrl = platforms.includes(platform) ? toAppUrl(url) : null;
    if (appUrl !== null) return { app, scheme, url: appUrl };
  }
  return null;
}

export function platformOf(device: { platform: string; maxTouchPoints: number }): Platform {
  // An iPad also reports "MacIntel", and only its touch points show the difference.
  if (device.platform.startsWith('Mac')) return device.maxTouchPoints > 1 ? 'other' : 'mac';
  return device.platform.startsWith('Win') ? 'windows' : 'other';
}
