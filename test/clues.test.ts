import { describe, expect, it } from "vitest";

import { browserFamily, browserSetup, clientIp, isThrowawayEmail, isWorkEmail, networkOf } from "../src/clues.js";
import { signupSchema } from "../src/signals.js";

describe("networkOf", () => {
  it("keeps only the neighbourhood of a public IPv4 address", () => {
    expect(networkOf("81.2.69.160")).toBe("81.2.69");
    expect(networkOf(" 81.2.69.1 ")).toBe("81.2.69");
  });

  it("keeps the first three groups of a public IPv6 address", () => {
    expect(networkOf("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3");
    expect(networkOf("2a02:810d::1")).toBe("2a02:810d:0");
    expect(networkOf("::ffff:81.2.69.160")).toBe("81.2.69");
  });

  it("gives nothing for private, local or malformed addresses", () => {
    for (const ip of ["10.0.0.1", "192.168.1.20", "172.16.5.4", "127.0.0.1", "100.64.0.1", "169.254.1.1", "::1", "fe80::1", "fd00::1", "300.1.1.1", "not an ip", "", null, undefined])
      expect(networkOf(ip), String(ip)).toBeNull();
  });
});

describe("clientIp", () => {
  it("uses the connection's own address unless told to trust a proxy", () => {
    const headers = new Headers({ "x-forwarded-for": "5.6.7.8" });
    expect(clientIp(headers, "9.9.9.9", false)).toBe("9.9.9.9");
    expect(clientIp(headers, null, false)).toBeNull();
  });

  it("behind a trusted proxy, reads the first forwarded address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" }), "10.0.0.2", true)).toBe("5.6.7.8");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.9" }), "10.0.0.2", true)).toBe("5.6.7.9");
    expect(clientIp(new Headers(), "10.0.0.2", true)).toBe("10.0.0.2");
  });
});

describe("browser setup", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

  it("reads only the browser family and system", () => {
    expect(browserFamily(chrome)).toBe("chrome/windows");
    expect(browserFamily(iphone)).toBe("safari/ios");
    expect(browserFamily(chrome.replace("Chrome/131.0 Safari", "Chrome/131.0 Safari/537.36 Edg/131.0"))).toBe("edge/windows");
    expect(browserFamily(undefined)).toBe("other/other");
  });

  it("ignores the browser version, so an update does not change the setup", () => {
    const setup = { tz: "Europe/Berlin", lang: "de-DE", screen: "1920x1080" };
    expect(browserSetup(chrome, setup)).toBe(browserSetup(chrome.replace("131.0", "132.0"), setup));
    expect(browserSetup(chrome, setup)).toBe("chrome/windows|Europe/Berlin|de-de|1920x1080");
  });

  it("needs the time zone and screen size", () => {
    expect(browserSetup(chrome, { lang: "de-DE" })).toBeNull();
    expect(browserSetup(chrome, undefined)).toBeNull();
  });

  it("accepts only a plain screen size from the browser", () => {
    const base = { key: "rb_pub_x", account_id: "a", device: "d" };
    expect(signupSchema.safeParse({ ...base, setup: { screen: "1920x1080" } }).success).toBe(true);
    expect(signupSchema.safeParse({ ...base, setup: { screen: "<script>" } }).success).toBe(false);
  });
});

describe("throwaway and work addresses", () => {
  it("recognises throwaway mail services, sub-domains included", () => {
    expect(isThrowawayEmail("x@mailinator.com")).toBe(true);
    expect(isThrowawayEmail("x@YOPMAIL.com")).toBe(true);
    expect(isThrowawayEmail("x@eu.mailinator.com")).toBe(true);
    expect(isThrowawayEmail("x@gmail.com")).toBe(false);
    expect(isThrowawayEmail("x@northpixel.com")).toBe(false);
    expect(isThrowawayEmail(undefined)).toBe(false);
  });

  it("treats company domains as work addresses, free and throwaway mail as not", () => {
    expect(isWorkEmail("anna@northpixel.com")).toBe(true);
    expect(isWorkEmail("anna@gmail.com")).toBe(false);
    expect(isWorkEmail("anna@hotmail.de")).toBe(false);
    expect(isWorkEmail("anna@gmx.de")).toBe(false);
    expect(isWorkEmail("anna@mailinator.com")).toBe(false);
    expect(isWorkEmail(undefined)).toBe(false);
  });
});
