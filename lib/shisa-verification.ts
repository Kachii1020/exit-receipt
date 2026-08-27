import OpenAI from "openai";
import {
  rawCheckoutExtractionSchema,
  type RawCheckoutExtraction,
} from "./analysis";
import {
  shisaVerificationSchema,
  type PatternMatch,
  type ShisaVerification,
} from "./sponsor-types";

function numericTokens(value: string): string[] {
  return Array.from(
    new Set(
      value.match(/[¥￥]?\d[\d,:.]*\s*(?:営業日|週間|日前|円|回|日|時|分|月|年)?/g) || [],
    ),
  );
}

export function fallbackVerification(
  sourceClause: string,
  explanation = "Japanese meaning verification was not available; source-backed extraction is retained.",
): ShisaVerification {
  return shisaVerificationSchema.parse({
    verdict: "insufficient",
    normalizedMeaningEnglish: explanation,
    fieldChecks: [],
    ambiguities: ["Shisa verification unavailable"],
    preservedTokens: numericTokens(sourceClause),
  });
}

function verificationPrompt(
  sourceClause: string,
  extraction: RawCheckoutExtraction,
  matches: PatternMatch[],
): string {
  return `
You are the Japanese-language verification stage of a consumer deadline tool.
Verify nuance; do not calculate dates or totals and do not invent any value.

Return JSON only with this exact shape:
{
  "verdict": "confirmed" | "conflict" | "insufficient",
  "normalizedMeaningEnglish": string,
  "fieldChecks": [{
    "field": "deadline_rule" | "reference_date" | "cancellation_channel" | "minimum_purchases" | "charges",
    "status": "confirmed" | "conflict" | "unclear",
    "reason": string,
    "evidenceFragment": string | null
  }],
  "ambiguities": string[],
  "preservedTokens": string[]
}

Rules:
- preservedTokens must contain every numeric/date/time/price token exactly as written in SOURCE CLAUSE.
- Mark conflict only when the Japanese directly contradicts an extracted field.
- Similar clauses are context, never proof of this merchant's rule.
- normalizedMeaningEnglish must preserve every amount, count, date, time, and channel restriction.

SOURCE CLAUSE:
${sourceClause}

OPENAI EXTRACTION:
${JSON.stringify({
    minimumPurchases: extraction.minimumPurchases,
    charges: extraction.charges,
    referenceEvent: extraction.referenceEvent,
    deadlineRule: extraction.deadlineRule,
    cancellationChannel: extraction.cancellation.channel,
  })}

QDRANT COMPARISONS:
${JSON.stringify(matches)}
`.trim();
}

function preservesSourceTokens(
  sourceClause: string,
  verification: ShisaVerification,
): boolean {
  const expected = numericTokens(sourceClause);
  return expected.every((token) => verification.preservedTokens.includes(token));
}

export async function verifyWithShisa(
  sourceClause: string,
  extraction: RawCheckoutExtraction,
  matches: PatternMatch[],
  apiKey: string,
  model: string,
): Promise<ShisaVerification> {
  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.shisa.ai/openai/v1",
  });
  const prompt = verificationPrompt(sourceClause, extraction, matches);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await client.chat.completions.create({
      model,
      temperature: 0.1,
      max_tokens: 1_200,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Return strict JSON. Preserve Japanese numeric tokens exactly. Never perform arithmetic.",
        },
        {
          role: "user",
          content:
            attempt === 0
              ? prompt
              : `${prompt}\n\nYour previous response failed schema or token validation. Repair it without adding facts.`,
        },
      ],
    });
    const content = response.choices[0]?.message.content;
    if (!content) continue;
    try {
      const verification = shisaVerificationSchema.parse(JSON.parse(content));
      if (preservesSourceTokens(sourceClause, verification)) {
        return verification;
      }
    } catch {
      // One constrained repair retry is allowed.
    }
  }

  throw new Error("invalid_shisa_verification");
}

export function applyShisaConflicts(
  extraction: RawCheckoutExtraction,
  verification: ShisaVerification,
): RawCheckoutExtraction {
  const safe = structuredClone(extraction);
  const conflicts = new Set(
    verification.fieldChecks
      .filter((check) => check.status === "conflict")
      .map((check) => check.field),
  );
  const missing = new Set(safe.missingFields);

  if (conflicts.has("deadline_rule")) {
    safe.deadlineRule = {
      kind: "none",
      anchor: "unknown",
      offsetValue: null,
      offsetUnit: null,
      approximate: false,
      explicitRoll: "unknown",
      dynamicTrigger: null,
      evidenceId: null,
    };
    missing.add("Verified cancellation deadline rule");
  }
  if (conflicts.has("reference_date")) {
    safe.referenceEvent = {
      ...safe.referenceEvent,
      date: null,
      evidenceId: null,
    };
    missing.add("Verified reference date");
  }
  if (conflicts.has("cancellation_channel")) {
    safe.cancellation.channel = {
      kind: "unknown",
      label: null,
      required: null,
      openWeekdays: null,
      opensAt: null,
      closesAt: null,
      closedOnPublicHolidays: null,
      evidenceId: null,
    };
    missing.add("Verified cancellation channel");
  }
  if (conflicts.has("minimum_purchases")) {
    safe.minimumPurchases = null;
    missing.add("Verified minimum purchase count");
  }
  if (conflicts.has("charges")) {
    safe.charges = [];
    missing.add("Verified recurring charges");
  }

  if (
    verification.verdict === "confirmed" &&
    verification.normalizedMeaningEnglish
  ) {
    safe.evidence = safe.evidence.map((item) =>
      item.id === safe.deadlineRule.evidenceId
        ? {
            ...item,
            explanationEnglish: verification.normalizedMeaningEnglish,
          }
        : item,
    );
  }

  safe.missingFields = [...missing];
  if (safe.missingFields.length > 0 && safe.status === "complete") {
    safe.status = "partial";
  }
  return rawCheckoutExtractionSchema.parse(safe);
}
