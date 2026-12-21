/**
 * The script you paste into your product, run against a small stand-in for the browser:
 * what it stores and what it sends.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("../public/rebound.js", import.meta.url), "utf8");

type Api = {
  signup: (id: string, email?: string) => Promise<unknown>;
  track: (feature: string) => Promise<unknown>;
  offer: () => Promise<unknown>;
  accepted: () => Promise<unknown>;
  consent: (yes: boolean) => void;
};

function load(attributes: Record<string, string> = {}) {
  const stored = new Map<string, string>();
  const sent: { url: string; body: Record<string, unknown> | undefined }[] = [];
  const all: Record<string, string> = { "data-key": "rb_pub_test", ...attributes };
  const document = {
    currentScript: {
      src: "https://rebound.example/rebound.js",
      getAttribute: (name: string) => all[name] ?? null,
    },
  };
  const window: { Rebound?: Api } = {};
  const localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };
  const fetch = (url: string, init?: { body?: string }) => {
    sent.push({ url, body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined });
    return Promise.resolve({ json: () => Promise.resolve({ ok: true, offer: null }) });
  };
  new Function("document", "window", "localStorage", "fetch", "navigator", "screen", SOURCE)(
    document,
    window,
    localStorage,
    fetch,
    { language: "en" },
    { width: 1, height: 1 },
  );
  return { api: window.Rebound!, stored, sent };
}

/** What a promise settles to, or "still waiting" if a page awaiting it would hang. */
function settled(promise: Promise<unknown>) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve("still waiting"), 20)),
  ]);
}

describe("waiting for the visitor's permission", () => {
  it("works straight away unless the page asks it to wait", async () => {
    const page = load();
    await page.api.signup("u1", "sam@example.com");
    expect(page.sent).toHaveLength(1);
    expect(page.stored.has("rebound_device")).toBe(true);
  });

  it("stores and sends nothing until permission is given, then reports the sign-up", async () => {
    const page = load({ "data-consent": "wait" });
    // The page's own sign-up code must not hang while the visitor decides.
    expect(await settled(page.api.signup("u1", "sam@example.com"))).toBeNull();
    await page.api.track("exports");
    expect(await page.api.offer()).toBeNull();
    await page.api.accepted();
    expect(page.sent).toHaveLength(0);
    expect(page.stored.size).toBe(0);

    page.api.consent(true);
    expect(page.sent).toHaveLength(1);
    expect(page.sent[0]!.url).toContain("/api/public/signup");
    expect(page.sent[0]!.body).toMatchObject({ account_id: "u1", email: "sam@example.com" });
    expect(page.sent[0]!.body!["device"]).toBe(page.stored.get("rebound_device"));
  });

  it("drops the waiting sign-up and forgets the browser when permission is refused", async () => {
    const page = load({ "data-consent": "wait" });
    await settled(page.api.signup("u1"));
    page.stored.set("rebound_device", "from-an-earlier-visit");
    page.api.consent(false);
    expect(await settled(page.api.signup("u2"))).toBeNull();
    expect(page.stored.size).toBe(0);
    page.api.consent(true);
    expect(page.sent).toHaveLength(0);
  });
});
