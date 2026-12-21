/**
 * Asks an AI model, through any OpenAI-compatible chat-completions endpoint, to explain one
 * group. Only the group's shape, your prices and your product description are sent (see
 * prompts.ts); never emails, account ids or browser ids.
 */
import {
  buildClusterPrompt,
  CATEGORIES,
  DIAGNOSIS_SYSTEM_PROMPT,
  draftProblems,
  finalizeDraft,
  OFFER_TYPES,
  retryMessage,
  type ClusterShape,
  type Pricing,
  type ProductContext,
} from "./prompts.js";

export type AiSettings = { url: string; key: string; model: string };

export type DiagnosisResult = {
  diagnosis: string;
  category: string;
  offer_type: string;
  offer_draft: string;
  confidence_note: string;
};

export type Message = { role: "system" | "user" | "assistant"; content: string };

/** A problem with the AI call, in words for the person who pressed the button. */
export class AiError extends Error {}

const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "group_diagnosis",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        diagnosis: { type: "string" },
        category: { type: "string", enum: CATEGORIES },
        offer_type: { type: "string", enum: OFFER_TYPES },
        offer_draft: { type: "string" },
        confidence_note: { type: "string" },
      },
      required: ["diagnosis", "category", "offer_type", "offer_draft", "confidence_note"],
    },
  },
} as const;

function parse(raw: string): DiagnosisResult {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new AiError("The AI's answer wasn't in the expected form. Try again, or choose a model that supports structured answers.");
  }
  const v = value as Partial<DiagnosisResult>;
  const fields = ["diagnosis", "category", "offer_type", "offer_draft", "confidence_note"] as const;
  if (!fields.every((f) => typeof v[f] === "string")) throw new AiError("The AI's answer was missing parts. Try again.");
  if (!(OFFER_TYPES as readonly string[]).includes(v.offer_type!)) throw new AiError("The AI recommended something Rebound doesn't know. Try again.");
  return v as DiagnosisResult;
}

async function ask(ai: AiSettings, messages: Message[]): Promise<{ result: DiagnosisResult; raw: string }> {
  const raw = await chatJson(ai, messages, RESPONSE_FORMAT);
  return { result: parse(raw), raw };
}

/** One chat-completions call that asks for a structured answer; returns the raw JSON text. */
export async function chatJson(ai: AiSettings, messages: Message[], responseFormat: unknown): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${ai.url.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ai.key}` },
      body: JSON.stringify({ model: ai.model, messages, response_format: responseFormat }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new AiError("The AI couldn't be reached. Check REBOUND_AI_URL and that this server can reach it.");
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new AiError("The AI refused the key. Check REBOUND_AI_KEY.");
    if (res.status === 429) throw new AiError("The AI is busy or out of credit right now. Try again in a moment.");
    throw new AiError(`The AI couldn't answer (error ${res.status}). Try again in a moment.`);
  }
  const json = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string } }> } | null;
  const raw = json?.choices?.[0]?.message?.content;
  if (!raw) throw new AiError("The AI returned an empty answer. Try again.");
  return raw;
}

/**
 * Explains one group. If the drafted offer would give away that the person was noticed,
 * asks once more; if it still does, keeps the answer but says so in the confidence note.
 */
export async function diagnoseGroup(
  ai: AiSettings,
  shape: ClusterShape,
  pricing: Pricing,
  product?: ProductContext,
): Promise<DiagnosisResult> {
  const messages: Message[] = [
    { role: "system", content: DIAGNOSIS_SYSTEM_PROMPT },
    { role: "user", content: buildClusterPrompt(shape, pricing, product) },
  ];
  const first = await ask(ai, messages);
  let result = first.result;

  let problems = result.offer_type !== "do nothing" ? draftProblems(result.offer_draft) : [];
  if (problems.length > 0) {
    ({ result } = await ask(ai, [
      ...messages,
      { role: "assistant", content: first.raw },
      { role: "user", content: retryMessage(problems) },
    ]));
    problems = result.offer_type !== "do nothing" ? draftProblems(result.offer_draft) : [];
  }

  return {
    ...result,
    offer_draft: finalizeDraft(result.offer_draft, product?.sender),
    confidence_note:
      problems.length > 0
        ? `${result.confidence_note} Check the draft before sending: it mentions ${problems.map((p) => `"${p}"`).join(", ")}.`
        : result.confidence_note,
  };
}
