/**
 * Bringing in accounts from your own system. Only the account id and email are read; the
 * email becomes the same fingerprint and masked form a sign-up from the browser gives.
 */
import { z } from "zod";

import { isThrowawayEmail } from "./clues.js";
import { emailRoot, fingerprint, maskEmail } from "./signals.js";

/** Accounts per call to the API. */
export const IMPORT_BATCH = 500;
/** Accounts per file on the admin screen; the API takes any number of calls. */
export const UPLOAD_MAX = 20_000;

/** The database can't hold this character, and no real account id or email has it. */
const noNul = (value: string) => !value.includes("\0");

/** Strict on purpose: anything beyond an account id and email is refused, not ignored. */
const accountSchema = z
  .object({
    account_id: z.string().trim().min(1).max(200).refine(noNul),
    email: z.string().trim().max(320).refine(noNul).optional(),
  })
  .strict();
export type ImportAccount = { account_id: string; email?: string | undefined };

export const importSchema = z
  .object({
    /** true: people who already use your product. false: someone who has just signed up. */
    existing: z.boolean(),
    accounts: z.array(accountSchema).min(1).max(IMPORT_BATCH),
  })
  .strict();

/** What is stored of an email: a fingerprint, a masked form, and what kind of address it is. */
export function emailClues(secret: string, email: string | undefined) {
  const root = email ? emailRoot(email) : null;
  return {
    emailHash: root ? fingerprint(secret, "email", root) : null,
    emailMasked: (email ? maskEmail(email) : null) ?? "hidden",
    throwaway: isThrowawayEmail(email),
  };
}

const ID_HEADINGS = new Set([
  "id",
  "accountid",
  "accountnumber",
  "accountno",
  "userid",
  "usernumber",
  "customerid",
  "customernumber",
  "uid",
  "uuid",
]);
/** Often a name rather than a number, so only used when no other column has the number. */
const LOOSE_ID_HEADINGS = new Set(["account", "user"]);
const EMAIL_HEADINGS = new Set(["email", "emailaddress", "mail", "useremail"]);
const heading = (cell: string) => cell.toLowerCase().replace(/[^a-z]/g, "");
const looksLikeEmail = (cell: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell);

/** Turns a file into text. Spreadsheets save CSV as UTF-8 and "Unicode text" as UTF-16. */
export function decodeList(bytes: Uint8Array): string {
  const [a, b] = bytes;
  const encoding = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

/** Splits a spreadsheet export into rows of cells, minding quotes. */
function toRows(text: string): string[][] {
  // Some spreadsheets put a "sep=;" line first to name the separator; the headings follow it.
  const source = text.replace(/^\uFEFF/, "").replace(/^"?sep=.?"?\r?\n/i, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].reduce((best, s) =>
    firstLine.split(s).length > firstLine.split(best).length ? s : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (c === separator) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n") endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

export type AccountList = {
  accounts: ImportAccount[];
  /** Lines left out: no account number, a number that is too long, or a repeat. */
  skipped: number;
  /** Other columns in the file. They are never stored. */
  ignoredColumns: string[];
  problem: string | null;
};

/**
 * Reads the account number and email from a list exported as CSV. Other
 * columns are left out and never stored.
 */
export function parseAccountList(text: string): AccountList {
  const failed = (problem: string): AccountList => ({
    accounts: [],
    skipped: 0,
    ignoredColumns: [],
    problem,
  });
  if (text.includes("\0")) return failed("This isn't a text file. Save the list as CSV and choose that file.");
  const rows = toRows(text);
  const first = rows[0];
  if (!first) return failed("The list is empty.");

  let idAt = first.findIndex((c) => ID_HEADINGS.has(heading(c)));
  if (idAt < 0) idAt = first.findIndex((c) => LOOSE_ID_HEADINGS.has(heading(c)));
  let emailAt = first.findIndex((c) => EMAIL_HEADINGS.has(heading(c)));
  const hasHeadings = idAt >= 0 || emailAt >= 0;
  if (!hasHeadings) {
    emailAt = first.findIndex(looksLikeEmail);
    if (first.length !== 2 || emailAt < 0) {
      return failed('Add a first line with the headings "account_id" and "email".');
    }
    idAt = 1 - emailAt;
  }
  if (idAt < 0) {
    return failed('The list needs a column with the account number, headed "account_id".');
  }

  const seen = new Map<string, ImportAccount>();
  let skipped = 0;
  for (const row of hasHeadings ? rows.slice(1) : rows) {
    const id = row[idAt] ?? "";
    const cell = emailAt >= 0 ? (row[emailAt] ?? "") : "";
    const email = cell.length <= 320 && looksLikeEmail(cell) ? cell : undefined;
    const earlier = seen.get(id);
    if (!id || id.length > 200 || earlier) {
      if (earlier && email && !earlier.email) earlier.email = email;
      skipped++;
      continue;
    }
    seen.set(id, email ? { account_id: id, email } : { account_id: id });
  }
  const accounts = [...seen.values()];
  if (accounts.length === 0) return failed("The list has no accounts in it.");
  return {
    accounts,
    skipped,
    ignoredColumns: hasHeadings ? first.filter((c, i) => c && i !== idAt && i !== emailAt) : [],
    problem: null,
  };
}
