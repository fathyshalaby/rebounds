import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/config.js";
import { emailRoot, fingerprint, maskEmail, newKeys, sameSecret, usageSchema } from "../src/signals.js";
import { MAX_FEATURES, mergeUsage } from "../src/store.js";

describe("emailRoot", () => {
  it("treats plus tags and Gmail dots as the same mailbox", () => {
    expect(emailRoot("M.ax+trial2@Gmail.com")).toBe("max@gmail.com");
    expect(emailRoot("max@googlemail.com")).toBe("max@gmail.com");
    expect(emailRoot("a.b+x@example.com")).toBe("a.b@example.com");
  });

  it("rejects things that are not addresses", () => {
    expect(emailRoot("nope")).toBeNull();
    expect(emailRoot("@example.com")).toBeNull();
    expect(emailRoot("+tag@example.com")).toBeNull();
  });
});

describe("maskEmail", () => {
  it("keeps only the first letter and the domain", () => {
    expect(maskEmail("Maria@Example.com")).toBe("m•••@example.com");
    expect(maskEmail("broken")).toBeNull();
  });
});

describe("fingerprint", () => {
  it("is stable for a secret and differs between secrets and kinds", () => {
    const a = fingerprint("s".repeat(32), "email", "max@gmail.com");
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprint("s".repeat(32), "email", "max@gmail.com")).toBe(a);
    expect(fingerprint("t".repeat(32), "email", "max@gmail.com")).not.toBe(a);
    expect(fingerprint("s".repeat(32), "device", "max@gmail.com")).not.toBe(a);
  });
});

describe("sameSecret", () => {
  it("matches only identical values", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abd", "abc")).toBe(false);
    expect(sameSecret("ab", "abc")).toBe(false);
  });
});

describe("usageSchema", () => {
  it("lower-cases feature names and refuses odd ones", () => {
    expect(usageSchema.parse({ key: "k", device: "d", feature: " Exports " }).feature).toBe("exports");
    expect(usageSchema.safeParse({ key: "k", device: "d", feature: "has space" }).success).toBe(false);
    expect(usageSchema.safeParse({ key: "k", device: "d", feature: "x".repeat(49) }).success).toBe(false);
  });
});

describe("mergeUsage", () => {
  it("adds counts and keeps the most-used names under the limit", () => {
    expect(mergeUsage({ api: 1, exports: 2 }, { exports: 1, sso: 4 })).toEqual({ api: 1, exports: 3, sso: 4 });
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i}`, i]));
    const merged = mergeUsage(many, {});
    expect(Object.keys(merged)).toHaveLength(MAX_FEATURES);
    expect(merged.f59).toBe(59);
    expect(merged.f0).toBeUndefined();
  });
});

describe("keys and config", () => {
  it("generates keys that pass the config check", () => {
    const config = loadConfig({ DATABASE_URL: "postgres://x", ...newKeys() });
    expect(config.publicKey).toMatch(/^rb_pub_[a-f0-9]{32}$/);
    expect(config.serverKey).toMatch(/^rb_sec_[a-f0-9]{64}$/);
    expect(config.port).toBe(3000);
  });

  it("names what is missing", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://x" })).toThrow(/REBOUND_PUBLIC_KEY/);
  });
});
