import THROWAWAY_LIST from "./throwaway-domains.js";

/**
 * Clues beyond the browser and the mailbox. None of them is stored as it is: the network
 * neighbourhood and the browser setup are fingerprinted with REBOUND_SECRET before they
 * reach the database, and wiped after 30 days.
 */

/** Mail services anyone can sign up to; any other domain is taken to be a work address. */
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.de", "gmx.net",
  "gmx.com", "web.de", "t-online.de", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "mail.ru",
  "fastmail.com", "hey.com", "tutanota.com", "qq.com", "163.com", "naver.com",
]);

let throwawaySet: Set<string> | null = null;

function domainOf(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 0) return null;
  const domain = email.slice(at + 1).trim().toLowerCase();
  return domain.includes(".") ? domain : null;
}

/** Whether an address uses a known throwaway-mail service (sub-domains included). */
export function isThrowawayEmail(email: string | null | undefined): boolean {
  const domain = domainOf(email);
  if (!domain) return false;
  throwawaySet ??= new Set(THROWAWAY_LIST.split("\n").filter(Boolean));
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (throwawaySet.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

/**
 * Whether an address is on a company's own domain: not a free mail service and not a
 * throwaway one. Two work addresses on the same domain are colleagues, not one person.
 */
export function isWorkEmail(email: string | null | undefined): boolean {
  const domain = domainOf(email);
  if (!domain) return false;
  if (FREE_MAIL.has(domain) || /^(hotmail|outlook|yahoo|live)\./.test(domain)) return false;
  return !isThrowawayEmail(email);
}

/**
 * The network a visitor came from, cut down to its neighbourhood: the first three parts of
 * an IPv4 address (a /24) or the first three groups of an IPv6 address (a /48). Private,
 * local and malformed addresses give null.
 */
export function networkOf(ip: string | null | undefined): string | null {
  let value = (ip ?? "").trim().toLowerCase();
  if (!value) return null;
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) value = mapped[1]!;
  const v4 = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    if ([a, b, c, d].some((n) => n > 255)) return null;
    if (a === 10 || a === 127 || a === 0 || (a === 192 && b === 168)) return null;
    if ((a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || a >= 224) return null;
    if (a === 100 && b >= 64 && b <= 127) return null;
    return `${a}.${b}.${c}`;
  }
  if (!value.includes(":") || !/^[0-9a-f:]+$/.test(value)) return null;
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (groups.some((g) => g.length === 0 || g.length > 4)) return null;
  const first = parseInt(groups[0]!, 16);
  // Only global addresses (2000::/3); loopback, link-local and private ranges carry no clue.
  if (first < 0x2000 || first > 0x3fff) return null;
  return groups
    .slice(0, 3)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":");
}

/**
 * The address a request came from. Without a trusted proxy in front, only the connection's
 * own address counts: anyone can write a forwarded-for header.
 */
export function clientIp(headers: Headers, socketAddress: string | null, trustProxy: boolean): string | null {
  if (trustProxy) {
    const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim();
    if (forwarded) return forwarded;
  }
  return socketAddress;
}

/** Browser family and operating system from a user agent, nothing finer. */
export function browserFamily(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "edge"
    : /Firefox\//.test(ua)
      ? "firefox"
      : /Chrome\/|CriOS\//.test(ua)
        ? "chrome"
        : /Safari\//.test(ua)
          ? "safari"
          : "other";
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "ios"
    : /Android/.test(ua)
      ? "android"
      : /Windows/.test(ua)
        ? "windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "mac"
          : /Linux/.test(ua)
            ? "linux"
            : "other";
  return `${browser}/${os}`;
}

export type BrowserSettings = { tz?: string | undefined; lang?: string | undefined; screen?: string | undefined };

/**
 * A browser's setup in one line: family, system, time zone, language and screen size.
 * Many people share a setup, so it only counts next to the network. Null without the time
 * zone and screen size, which a private window keeps but a different computer rarely shares.
 */
export function browserSetup(userAgent: string | null | undefined, setup: BrowserSettings | undefined): string | null {
  if (!setup?.tz || !setup.screen) return null;
  return [browserFamily(userAgent), setup.tz, (setup.lang ?? "").toLowerCase(), setup.screen].join("|");
}
