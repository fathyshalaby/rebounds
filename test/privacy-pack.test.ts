import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { privacyPack, privacyPackHtml } from "../src/privacy-pack.js";

const about = { company: "Acme GmbH", product: "Acme <Books>", retentionMonths: 13, aiHost: "api.example.com" };

describe("the privacy documents you can download", () => {
  it("cover what a risk assessment must, your reason in law and the records entry", () => {
    expect(privacyPack(about).map((s) => s.heading)).toEqual([
      "Who does what",
      "Risk assessment: what happens and why",
      "Risk assessment: is it necessary and fair?",
      "Risk assessment: what could go wrong, and what limits it",
      "Your reason in law",
      "Entry for your record of processing",
      "Paragraph for your privacy notice",
      "Before you switch Rebound on",
    ]);
  });

  it("fill in what Rebound knows, leave gaps for the rest, and say they are a draft", () => {
    const html = privacyPackHtml(about, new Date("2026-12-21T00:00:00Z"));
    expect(html).toContain("Acme GmbH, 21 December 2026. Draft.");
    expect(html).toContain("13 months");
    expect(html).toContain("api.example.com");
    expect(html).toContain("Acme &lt;Books&gt;");
    expect(html).not.toContain("<Books>");
    const blank = privacyPackHtml({ company: "", product: "", retentionMonths: 1, aiHost: null });
    expect(blank).toContain("[your company]");
    expect(blank).toContain("1 month ");
    expect(blank).toContain("AI is switched off");
  });

  it("describe a self-hosted install: nobody but you has the data", () => {
    const text = JSON.stringify(privacyPack(about));
    expect(text).toMatch(/runs on your own servers/);
    expect(text).toMatch(/never stored in full/);
    expect(text).toMatch(/30 days/);
    expect(text).not.toMatch(/fully compliant|guarantee|anonymous data/i);
  });
});

describe("install instructions", () => {
  it.each(["README.md", "docs/integrate.md", "public/rebound.js"])("%s waits for permission by default", (file) => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const tags = text.match(/<script src="[^"]*rebound\.js"[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    expect(tags[0]).toContain('data-consent="wait"');
    expect(text).toContain("Rebound.consent(true");
  });
});
