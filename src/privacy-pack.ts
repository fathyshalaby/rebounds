/**
 * Your data-protection paperwork, filled in as far as Rebound can: a draft risk assessment
 * (GDPR Article 35), a note on your reason in law, the entry for your record of processing
 * (Article 30) and a paragraph for your privacy notice. Rebound runs on your servers, so you
 * are the controller and nobody else has the data. [Gaps] are for what only you can decide.
 */
export type PackDetails = {
  company: string;
  product: string;
  retentionMonths: number;
  /** Where explanations are written, or null when AI is switched off. */
  aiHost: string | null;
};

export type PackSection = {
  heading: string;
  /** Shown before the list or table. */
  intro?: string[];
  points?: string[];
  table?: { head: string[]; rows: string[][] };
  /** Shown after it. */
  text?: string[];
};

function names({ company, product, retentionMonths }: PackDetails) {
  return {
    company: company.trim() || "[your company]",
    product: product.trim() || "[your product]",
    kept: `${retentionMonths} month${retentionMonths === 1 ? "" : "s"}`,
  };
}

/** The paragraph for the customer's own privacy notice. */
export function privacyNotice(details: PackDetails): string {
  const { company, product, kept } = names(details);
  return `To keep our free plan fair and to offer plans that fit how people use ${product}, ${company} uses Rebound, software on our own servers that recognises when several free accounts probably belong to one person. It records your account ID, a masked and scrambled form of your email address, the dates you signed up and signed in, the features you use, the offers you see and whether you pay. If you agree, it also stores a random identifier in your browser and, for 30 days, a scrambled form of your network neighbourhood and browser settings. Your full email address and your network address are never stored. Based on this we may show or send you an offer, and its price may be tailored to you. Nobody is blocked or refused automatically. Records are deleted ${kept} after we last recorded you using ${product} (or after we added your account to the list, if you haven't used it since), or sooner if you ask. You can object, ask for your data or ask us to delete it at any time: [your contact address].`;
}

export function privacyPack(details: PackDetails): PackSection[] {
  const { company, product, kept } = names(details);
  const { aiHost } = details;
  return [
    {
      heading: "Who does what",
      intro: [
        `${company} decides why and how its users' data is used. In data-protection law that makes it the controller. Rebound is software that runs on your own servers: its makers never receive the data, so there is no contract with them to sign. Your hosting provider and your AI provider, if you use one, are your processors.`,
      ],
      table: {
        head: ["Task", "Who"],
        rows: [
          ["Having a reason in law for using the data", company],
          ["Telling users, in the privacy notice", company],
          ["Asking permission before anything is stored in a browser", company],
          ["Deciding what to do about a group, and checking every offer", company],
          ["Answering users who ask for, object to or want their data deleted", company],
          ["Keeping the server, its keys and its backups safe", company],
          ["Reporting a data breach to the authority and, where needed, to users", company],
          ["Contracts with the hosting and AI providers", company],
          [`Deleting records after ${kept}, and at once when you ask`, "The software"],
          ["Marking AI-written text so software can recognise it", "The software"],
        ],
      },
    },
    {
      heading: "Risk assessment: what happens and why",
      intro: [
        `Purpose: find out which free accounts of ${product} probably belong to the same person or team, understand why they don't pay, and offer them a plan that fits.`,
        "People affected: people with a free account, including those who only ever have one.",
      ],
      points: [
        "From sign-up and sign-in: the account ID, the dates, and the email address. The address is turned into a masked form and a scrambled code on arrival and is never stored in full.",
        "From the browser, once the visitor has given permission (the install code waits for it unless you switch that off): a random identifier, and a scrambled code of the network neighbourhood and browser settings that is wiped after 30 days.",
        "From use of the product: names of features, offers seen or clicked, and whether the account pays.",
        aiHost
          ? `Fixed rules, not AI, decide which accounts are grouped. When someone asks for it, AI at ${aiHost} suggests why a group doesn't pay and drafts a message. It sees counts, dates, how the accounts are linked, feature names and use, your prices, and your company's and product's name and description, never emails or account IDs.`
          : "Fixed rules, not AI, decide which accounts are grouped. AI is switched off.",
        `Kept for ${kept} after Rebound last heard from the account, or after you sent it if it never did, then deleted automatically.`,
      ],
    },
    {
      heading: "Risk assessment: is it necessary and fair?",
      points: [
        `Why it is needed: [for example, how many repeat accounts ${product} sees and what they cost].`,
        "Why less data wouldn't do: matching needs something that stays the same between accounts. Scrambled codes are used in place of the data itself wherever that is enough.",
        `A lighter option: ${company} can send only account IDs and emails from its own server, at sign-up and each sign-in, and leave the browser script out. Nothing is then stored in anyone's browser, but fewer repeat accounts are found.`,
        "What users expect: [say whether your terms limit people to one free account, and how your privacy notice explains this].",
        "What people can do: object, get a copy, or have their record deleted, which also takes them out of their group. For someone who objects, delete the record and stop sending that account to Rebound, or it is recorded again at the next sign-in.",
      ],
    },
    {
      heading: "Risk assessment: what could go wrong, and what limits it",
      table: {
        head: ["Risk", "What limits it", "Your view of what remains"],
        rows: [
          [
            "Two different people are grouped, such as a couple sharing a computer",
            "Accounts that both stay in use are separated automatically; colleagues on one company domain aren't grouped by network; each group shows how sure Rebound is; a person can separate accounts for good",
            "[low / medium / high]",
          ],
          [
            "Someone is treated unfairly because of a wrong guess",
            "Rebound blocks nobody. It only suggests offers, and a person approves each one",
            "[low / medium / high]",
          ],
          [
            "A person feels watched when an offer arrives",
            "Offers never mention other accounts; the privacy notice explains the practice openly",
            "[low / medium / high]",
          ],
          [
            "Data is stored in a browser without permission",
            "The install code stores and sends nothing until your product says the visitor agreed",
            "[low / medium / high]",
          ],
          [
            "The data leaks",
            "Emails and network addresses aren't stored; codes are scrambled with a secret only your server has; every teammate signs in with their own password",
            "[low / medium / high]",
          ],
          [
            "Data is kept for too long",
            `Automatic deletion after ${kept}; network and browser codes after 30 days`,
            "[low / medium / high]",
          ],
          [
            "Data is handled outside Europe",
            aiHost
              ? `[Where your server is, and where ${aiHost} handles requests, with the safeguards that apply]`
              : "[Where your server is, with the safeguards that apply]",
            "[low / medium / high]",
          ],
        ],
      },
      text: [
        "Result: [the remaining risk is acceptable / we will also do …]. If a high risk remains, you must ask your data protection authority before starting. Ask your data protection officer for advice if you have one, and note it here.",
        "Decided by, and date: [name, role, date]. Look at this again when you change what you send or how you use groups.",
      ],
    },
    {
      heading: "Your reason in law",
      text: [
        `Suggested: legitimate interests (GDPR, Article 6(1)(f)). The interest is keeping a free plan affordable and offering ${product}'s users a plan that fits. It is weighed against the limited, scrambled data, the short storage, and the fact that nobody is blocked.`,
        "Storing the random identifier in a browser is a separate question. In the EU it usually needs the visitor's permission first, whatever the reason above. That is why the install code waits for it.",
        "Sending an offer by email follows your country's rules on marketing email, which often ask for permission too.",
        "If you sell to consumers and the price in an offer was tailored to them automatically, EU consumer law asks you to say so before they buy.",
        "Your conclusion: [write down why your interest outweighs the effect on your users, or which other reason you rely on].",
      ],
    },
    {
      heading: "Entry for your record of processing",
      table: {
        head: ["Field", "Entry"],
        rows: [
          ["Controller", `${company}, [address, contact, data protection officer if any]`],
          ["Activity", `Recognising repeat free accounts of ${product} and making offers`],
          ["People", "Users with free accounts"],
          [
            "Data",
            "Account ID; masked email and scrambled code of it; whether the email is a throwaway one; random browser identifier; scrambled network and browser codes (30 days); sign-up and last-seen dates; feature use; offers seen and clicked; payment status and amount",
          ],
          ["Special categories", "None"],
          [
            "Recipients",
            aiHost
              ? `[Your hosting provider]; ${aiHost} (counts, dates, links between accounts, feature use, prices, and your company and product description; no emails or account IDs)`
              : "[Your hosting provider]",
          ],
          [
            "Countries outside the EEA",
            "[None, or which ones and with which safeguards]",
          ],
          ["Deleted after", `${kept} after the account was last heard from or sent; network and browser codes after 30 days`],
          [
            "Security",
            "Scrambled codes in place of emails, browser identifiers and network addresses; personal sign-ins with roles; [encrypted connection, backups, who has access to the server]",
          ],
        ],
      },
    },
    { heading: "Paragraph for your privacy notice", text: [privacyNotice(details)] },
    {
      heading: "Before you switch Rebound on",
      points: [
        "The paragraph above is in your privacy notice.",
        "Your permission banner covers the random browser identifier, and your developer has connected the visitor's answer to Rebound.",
        "Your developer passes on deletion requests automatically, or someone does it by hand on the admin screen. Accounts of people who objected are no longer sent.",
        "Someone reads every AI-written offer before it is sent.",
        "Nobody loses access only because Rebound grouped their accounts.",
        "Your adviser has checked these documents.",
      ],
    },
  ];
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The documents as one file that opens in a word processor. */
export function privacyPackHtml(details: PackDetails, now = new Date()): string {
  const { company } = names(details);
  const date = now.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const row = (cells: string[], tag: "td" | "th") =>
    `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("")}</tr>`;
  const sections = privacyPack(details).map((s) =>
    [
      `<h2>${escapeHtml(s.heading)}</h2>`,
      ...(s.intro ?? []).map((t) => `<p>${escapeHtml(t)}</p>`),
      ...(s.table
        ? [
            `<table>${row(s.table.head, "th")}${s.table.rows.map((r) => row(r, "td")).join("")}</table>`,
          ]
        : []),
      ...(s.points
        ? [`<ul>${s.points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`]
        : []),
      ...(s.text ?? []).map((t) => `<p>${escapeHtml(t)}</p>`),
    ].join("\n"),
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Data protection documents for using Rebound</title>
<style>
body { font-family: Calibri, Arial, sans-serif; max-width: 46em; margin: 2em auto; line-height: 1.5; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; }
th, td { border: 1px solid #999; padding: 6px 8px; text-align: left; vertical-align: top; }
</style>
</head>
<body>
<h1>Data protection documents for using Rebound</h1>
<p><strong>${escapeHtml(company)}, ${date}. Draft.</strong> Rebound filled in how the service works. Fill in the parts in [square brackets] and have your adviser check it. The decisions are yours; this is not legal advice.</p>
${sections.join("\n")}
</body>
</html>
`;
}
