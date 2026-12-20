/**
 * Fills a running Rebound with made-up sign-ups, so you can try the admin screen before
 * adding the snippet to your product. Every address is on example domains or invented.
 *
 *   npm run demo            # uses REBOUND_URL (default http://localhost and the PORT in .env) and the keys in .env
 *
 * Only for a test install: the sign-ups go in like real ones.
 */
import { randomUUID } from "node:crypto";

type Person = {
  /** One browser per entry; each account in the inner list signs up from that browser. */
  browsers: Array<Array<{ account: string; email?: string }>>;
  features?: string[];
  paid?: { account: string; amount: number };
};

/** Each entry is one person or team; the comment says why Rebound groups them. */
export const DEMO_PEOPLE: Person[] = [
  // The same Gmail inbox with +tags and dots: one mailbox, four free accounts.
  {
    browsers: [
      [{ account: "u_1001", email: "maya.lopez@gmail.com" }],
      [{ account: "u_1002", email: "mayalopez+trial2@gmail.com" }],
      [{ account: "u_1003", email: "m.a.y.a.lopez@gmail.com" }],
      [{ account: "u_1004", email: "mayalopez+again@gmail.com" }],
    ],
    features: ["exports", "api", "share-links"],
  },
  // A small agency sharing one laptop, with a fresh work address every month.
  {
    browsers: [
      [
        { account: "u_2001", email: "studio@northbeam.example" },
        { account: "u_2002", email: "hello@northbeam.example" },
        { account: "u_2003", email: "projects@northbeam.example" },
      ],
    ],
    features: ["exports", "team-invites", "custom-domain", "pdf"],
  },
  // Same browser, different addresses; the third account later starts paying.
  {
    browsers: [
      [
        { account: "u_3001", email: "devon.k@outlook.example" },
        { account: "u_3002", email: "dk.builds@proton.example" },
        { account: "u_3003", email: "devon@kline.example" },
      ],
    ],
    features: ["api", "webhooks"],
    paid: { account: "u_3003", amount: 29 },
  },
  // Two browsers, linked by one mailbox: the laptop and the phone.
  {
    browsers: [
      [{ account: "u_4001", email: "sam.ortiz@gmail.com" }, { account: "u_4002" }],
      [{ account: "u_4003", email: "samortiz+work@gmail.com" }],
    ],
    features: ["pdf", "templates"],
  },
  // A family computer: two people, one browser. Worth marking as real shared use.
  {
    browsers: [
      [
        { account: "u_5001", email: "anna.berg@mail.example" },
        { account: "u_5002", email: "leo.berg@mail.example" },
      ],
    ],
    features: ["templates"],
  },
  // Honest single sign-ups: Rebound leaves these alone.
  { browsers: [[{ account: "u_6001", email: "priya@fernhill.example" }]], features: ["exports"] },
  { browsers: [[{ account: "u_6002", email: "tom@quayside.example" }]] },
  { browsers: [[{ account: "u_6003", email: "lena.h@gmail.com" }]], features: ["api"] },
];

async function post(base: string, path: string, body: unknown, serverKey?: string) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(serverKey ? { Authorization: `Bearer ${serverKey}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${await res.text()}`);
}

export async function seedDemo(base: string, publicKey: string, serverKey: string) {
  let signups = 0;
  for (const person of DEMO_PEOPLE) {
    const devices: string[] = [];
    for (const browser of person.browsers) {
      const device = randomUUID();
      devices.push(device);
      for (const { account, email } of browser) {
        await post(base, "/api/public/signup", { key: publicKey, account_id: account, device, ...(email ? { email } : {}) });
        signups++;
      }
    }
    for (const [i, feature] of (person.features ?? []).entries()) {
      // A few uses each, so the busiest features stand out.
      for (let n = 0; n < 3 + ((i * 5) % 7); n++) {
        await post(base, "/api/public/usage", { key: publicKey, device: devices[0], feature });
      }
    }
    if (person.paid) await post(base, "/api/public/paid", { account_id: person.paid.account, amount: person.paid.amount }, serverKey);
  }
  return signups;
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const base = (process.env["REBOUND_URL"] ?? `http://localhost:${process.env["PORT"] ?? 3000}`).replace(/\/$/, "");
  const publicKey = process.env["REBOUND_PUBLIC_KEY"];
  const serverKey = process.env["REBOUND_SERVER_KEY"];
  if (!publicKey || !serverKey) {
    console.error("Set REBOUND_PUBLIC_KEY and REBOUND_SERVER_KEY, or run from the folder with your .env.");
    process.exit(1);
  }
  seedDemo(base, publicKey, serverKey)
    .then((n) => console.log(`Added ${n} demo sign-ups. Open ${base}/admin to see the groups.`))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
