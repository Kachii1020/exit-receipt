import OpenAI from "openai";
import {
  extractionJsonSchema,
  finalizeAnalysis,
  type CheckoutAnalysis,
  rawCheckoutExtractionSchema,
  type RawCheckoutExtraction,
} from "./analysis";

const EXTRACTION_PROMPT = `
You extract source-backed contract facts for a pre-purchase consumer safety tool.
Inspect one Japanese ecommerce screenshot. Do not calculate dates or totals.

First classify it:
- pre_purchase_checkout: a final confirmation, order review, offer, or checkout visible before payment.
- post_purchase_document: a receipt, booking confirmation, ticket, invoice, or completed order.
- unsupported: unrelated content or a document outside the supported scope.
- unclear: the image is relevant but its stage cannot be determined.

For a pre-purchase checkout, extract only visibly supported facts:
- prices, occurrences, minimum purchase count, and automatic renewal
- the future reference event and its full date, if a year/month/day is visible
- the cancellation rule's anchor, numeric offset, calendar-day, calendar-week, or business-day unit, and whether it is approximate
- an explicit previous-business-day roll only when the Japanese text says it
- a dynamic trigger such as shipment preparation when there is no numeric date rule
- the required cancellation channel, visible weekday availability, opening/closing times, and explicit holiday closure
- exact original Japanese evidence for every extracted premise and finding

Rules:
- Do not subtract dates, count business days, calculate totals/multipliers, or make legal judgments.
- Never infer a missing year, price, occurrence, date, weekday, holiday policy, time, method, fee, or roll convention.
- Normalize complete visible dates to YYYY-MM-DD. If the year is absent, date must be null.
- Map Monday through Sunday to 1 through 7 only when availability is visible.
- Set approximate=true for 約, ranges, or other non-exact offsets.
- Set deadlineRule.kind=dynamic_state for conditions such as 発送準備に入る前 that do not give a numeric calendar offset.
- Set explicitRoll=previous_business_day only for wording such as 土日祝日の場合は前営業日. Otherwise use none; use unknown when the screenshot says a roll applies but does not define it.
- Use null and add a plain-English field name to missingFields when absent.
- Every charge must reference evidence that contains its visible Japanese price.
- Every confirmed finding must reference evidence. Only missing_information may use null.
- The deadline rule, reference date, and channel must each reference evidence when present.
- For post_purchase_document and unsupported, classify only; use empty arrays and neutral none/unknown/null objects for contract fields.
- status is complete only when the supported checkout has enough visible information for a deadline result and any displayed minimum commitment; partial when supported but incomplete; unsupported otherwise.
`.trim();

export async function analyzeCheckoutImage(
  image: Buffer,
  mimeType: string,
  apiKey: string,
): Promise<CheckoutAnalysis> {
  const extraction = await extractCheckoutImage(image, mimeType, apiKey);
  return finalizeAnalysis(extraction);
}

export async function extractCheckoutImage(
  image: Buffer,
  mimeType: string,
  apiKey: string,
): Promise<RawCheckoutExtraction> {
  const client = new OpenAI({ apiKey });
  const imageUrl = `data:${mimeType};base64,${image.toString("base64")}`;

  const response = await client.responses.create({
    model: "gpt-5.4-mini",
    store: false,
    reasoning: { effort: "low" },
    max_output_tokens: 4_000,
    input: [
      {
        role: "user",
        content: [
          { type: "input_text", text: EXTRACTION_PROMPT },
          { type: "input_image", image_url: imageUrl, detail: "high" },
        ],
      },
    ],
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "japanese_checkout_extraction",
        description:
          "Visible Japanese checkout deadline and price facts before deterministic calculation.",
        strict: true,
        schema: extractionJsonSchema,
      },
    },
  });

  if (!response.output_text) {
    throw new Error("empty_model_response");
  }

  let extraction: unknown;
  try {
    extraction = JSON.parse(response.output_text);
  } catch {
    throw new Error("invalid_model_json");
  }

  return rawCheckoutExtractionSchema.parse(extraction);
}
