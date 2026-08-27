import { z } from "zod";
import {
  JAPAN_PUBLIC_HOLIDAYS_2026,
  calculateDeadline,
  isValidIsoDate,
} from "./deadline";

export const documentClassificationSchema = z.enum([
  "pre_purchase_checkout",
  "post_purchase_document",
  "unsupported",
  "unclear",
]);

export const analysisStatusSchema = z.enum([
  "complete",
  "partial",
  "unsupported",
]);

export const findingTypeSchema = z.enum([
  "recurring_charge",
  "price_increase",
  "minimum_purchase",
  "restricted_cancellation",
  "cancellation_penalty",
  "deadline",
  "channel_closed",
  "dynamic_deadline",
  "missing_information",
]);

export const deadlineAnchorSchema = z.enum([
  "next_shipment",
  "next_delivery",
  "product_arrival",
  "next_order_confirmation",
  "unknown",
]);

const isoDateSchema = z
  .string()
  .refine(isValidIsoDate, { message: "Expected a real YYYY-MM-DD date" });
const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const referenceEventSchema = z
  .object({
    kind: deadlineAnchorSchema,
    date: isoDateSchema.nullable(),
    evidenceId: z.string().min(1).nullable(),
  })
  .strict();

export const deadlineRuleSchema = z
  .object({
    kind: z.enum(["relative_date", "dynamic_state", "none"]),
    anchor: deadlineAnchorSchema,
    offsetValue: z.number().int().positive().nullable(),
    offsetUnit: z
      .enum(["calendar_days", "calendar_weeks", "business_days"])
      .nullable(),
    approximate: z.boolean(),
    explicitRoll: z.enum([
      "previous_business_day",
      "none",
      "unknown",
    ]),
    dynamicTrigger: z.string().min(1).nullable(),
    evidenceId: z.string().min(1).nullable(),
  })
  .strict();

export const contactChannelSchema = z
  .object({
    kind: z.enum([
      "phone",
      "web_form",
      "mypage",
      "email",
      "other",
      "unknown",
    ]),
    label: z.string().min(1).nullable(),
    required: z.boolean().nullable(),
    openWeekdays: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .refine((days) => new Set(days).size === days.length, {
        message: "Weekdays must be unique",
      })
      .nullable(),
    opensAt: localTimeSchema.nullable(),
    closesAt: localTimeSchema.nullable(),
    closedOnPublicHolidays: z.boolean().nullable(),
    evidenceId: z.string().min(1).nullable(),
  })
  .strict();

export const deadlineCalculationSchema = z
  .object({
    status: z.enum(["exact", "date_only", "needs_input", "not_computable"]),
    contractualDeadlineDate: isoDateSchema.nullable(),
    reachableDeadlineAt: z.string().nullable(),
    displayTimezone: z.literal("Asia/Tokyo"),
    adjustments: z.array(z.string()),
    missingInputs: z.array(z.string()),
    steps: z.array(
      z
        .object({
          label: z.string(),
          value: z.string(),
          evidenceId: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const actionTraceSchema = z
  .object({
    clauseEvidenceId: z.string().nullable(),
    action: z.string(),
    deadline: z.string().nullable(),
    deadlineStatus: deadlineCalculationSchema.shape.status,
    proofToKeep: z.array(z.string()),
  })
  .strict();

export const rawCheckoutExtractionSchema = z
  .object({
    classification: documentClassificationSchema,
    status: analysisStatusSchema,
    merchant: z.string().nullable(),
    product: z.string().nullable(),
    advertisedPriceYen: z.number().int().nonnegative().nullable(),
    charges: z.array(
      z
        .object({
          label: z.string().min(1),
          amountYen: z.number().int().nonnegative(),
          occurrences: z.number().int().positive(),
          evidenceId: z.string().min(1),
        })
        .strict(),
    ),
    minimumPurchases: z.number().int().positive().nullable(),
    autoRenew: z.boolean().nullable(),
    referenceEvent: referenceEventSchema,
    deadlineRule: deadlineRuleSchema,
    cancellation: z
      .object({
        method: z.string().nullable(),
        noticeRequirement: z.string().nullable(),
        earliestExit: z.string().nullable(),
        penaltyYen: z.number().int().nonnegative().nullable(),
        channel: contactChannelSchema,
      })
      .strict(),
    findings: z.array(
      z
        .object({
          type: findingTypeSchema,
          title: z.string().min(1),
          explanation: z.string().min(1),
          evidenceId: z.string().nullable(),
        })
        .strict(),
    ),
    evidence: z.array(
      z
        .object({
          id: z.string().min(1),
          originalJapanese: z.string().min(1),
          explanationEnglish: z.string().min(1),
        })
        .strict(),
    ),
    missingFields: z.array(z.string().min(1)),
  })
  .strict();

export type RawCheckoutExtraction = z.infer<typeof rawCheckoutExtractionSchema>;

export const checkoutAnalysisSchema = rawCheckoutExtractionSchema
  .extend({
    minimumCommitmentYen: z.number().int().nonnegative().nullable(),
    advertisedPriceMultiplier: z.number().nonnegative().nullable(),
    deadline: deadlineCalculationSchema,
    actionTrace: z.array(actionTraceSchema),
  })
  .strict();

export type CheckoutAnalysis = z.infer<typeof checkoutAnalysisSchema>;

const OUT_OF_SCOPE: RawCheckoutExtraction["classification"][] = [
  "post_purchase_document",
  "unsupported",
];

function emptyDeadline(
  status: "needs_input" | "not_computable",
  missingInputs: string[],
) {
  return deadlineCalculationSchema.parse({
    status,
    contractualDeadlineDate: null,
    reachableDeadlineAt: null,
    displayTimezone: "Asia/Tokyo",
    adjustments: [],
    missingInputs,
    steps: [],
  });
}

function actionForChannel(
  channel: RawCheckoutExtraction["cancellation"]["channel"],
): string {
  switch (channel.kind) {
    case "phone":
      return "Call the cancellation line before the safety cutoff";
    case "web_form":
      return "Submit the cancellation form before the deadline";
    case "mypage":
      return "Complete cancellation in My Page before the deadline";
    case "email":
      return "Send the cancellation email before the deadline";
    default:
      return channel.label
        ? `Use ${channel.label} before the deadline`
        : "Confirm the cancellation channel before buying";
  }
}

function proofForChannel(
  channel: RawCheckoutExtraction["cancellation"]["channel"],
): string[] {
  switch (channel.kind) {
    case "phone":
      return [
        "Screenshot the call history with date and time",
        "Save any cancellation number or confirmation message",
      ];
    case "web_form":
      return [
        "Screenshot the completed form before submitting",
        "Save the submission screen and confirmation email",
      ];
    case "mypage":
      return [
        "Screenshot the cancellation confirmation screen",
        "Save the confirmation email",
      ];
    case "email":
      return ["Keep the sent email with its timestamp", "Save any reply"];
    default:
      return ["Keep a dated record of the cancellation attempt"];
  }
}

/**
 * Converts extraction-only model output into the public result.
 * All money and deadline arithmetic happens here, never in the model.
 */
export function finalizeAnalysis(input: unknown): CheckoutAnalysis {
  const raw = rawCheckoutExtractionSchema.parse(input);

  if (OUT_OF_SCOPE.includes(raw.classification)) {
    return checkoutAnalysisSchema.parse({
      ...raw,
      status: "unsupported",
      advertisedPriceYen: null,
      charges: [],
      minimumPurchases: null,
      autoRenew: null,
      referenceEvent: {
        kind: "unknown",
        date: null,
        evidenceId: null,
      },
      deadlineRule: {
        kind: "none",
        anchor: "unknown",
        offsetValue: null,
        offsetUnit: null,
        approximate: false,
        explicitRoll: "unknown",
        dynamicTrigger: null,
        evidenceId: null,
      },
      minimumCommitmentYen: null,
      advertisedPriceMultiplier: null,
      deadline: emptyDeadline("not_computable", ["Pre-purchase checkout"]),
      actionTrace: [],
    });
  }

  const evidenceIds = new Set(raw.evidence.map((item) => item.id));
  const hasEvidence = (id: string | null) => id !== null && evidenceIds.has(id);

  const chargesHaveEvidence =
    raw.charges.length > 0 &&
    raw.charges.every((charge) => hasEvidence(charge.evidenceId));
  const occurrences = raw.charges.reduce(
    (sum, charge) => sum + charge.occurrences,
    0,
  );
  const commitmentIsComplete =
    raw.classification === "pre_purchase_checkout" &&
    raw.minimumPurchases !== null &&
    occurrences === raw.minimumPurchases &&
    chargesHaveEvidence;

  const minimumCommitmentYen = commitmentIsComplete
    ? raw.charges.reduce(
        (sum, charge) => sum + charge.amountYen * charge.occurrences,
        0,
      )
    : null;

  const advertisedPriceMultiplier =
    minimumCommitmentYen !== null &&
    raw.advertisedPriceYen !== null &&
    raw.advertisedPriceYen > 0
      ? Number((minimumCommitmentYen / raw.advertisedPriceYen).toFixed(1))
      : null;

  let lostEvidence = false;
  const findings = raw.findings.map((finding) => {
    if (finding.type === "missing_information") {
      return { ...finding, evidenceId: null };
    }
    if (!hasEvidence(finding.evidenceId)) {
      lostEvidence = true;
      return {
        type: "missing_information" as const,
        title: "Evidence not found",
        explanation:
          "This condition could not be tied to visible Japanese text in the screenshot.",
        evidenceId: null,
      };
    }
    return finding;
  });

  const ruleHasEvidence =
    raw.deadlineRule.kind === "none" ||
    hasEvidence(raw.deadlineRule.evidenceId);
  const referenceHasEvidence =
    raw.referenceEvent.date === null || hasEvidence(raw.referenceEvent.evidenceId);
  const channelHasEvidence =
    raw.cancellation.channel.kind === "unknown" ||
    hasEvidence(raw.cancellation.channel.evidenceId);

  const safeReference = referenceHasEvidence
    ? raw.referenceEvent
    : { ...raw.referenceEvent, date: null };
  const safeChannel = channelHasEvidence ? raw.cancellation.channel : null;

  let deadline;
  if (!ruleHasEvidence) {
    deadline = emptyDeadline("needs_input", [
      "Source evidence for the cancellation rule",
    ]);
    lostEvidence = true;
  } else {
    deadline = deadlineCalculationSchema.parse(
      calculateDeadline({
        rule: raw.deadlineRule,
        referenceEvent: safeReference,
        channel: safeChannel,
        publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
      }),
    );
  }

  if (!referenceHasEvidence || !channelHasEvidence) {
    lostEvidence = true;
  }

  const deadlineValue =
    deadline.reachableDeadlineAt || deadline.contractualDeadlineDate;
  const traceChannel =
    safeChannel ||
    ({
      kind: "unknown",
      label: null,
      required: null,
      openWeekdays: null,
      opensAt: null,
      closesAt: null,
      closedOnPublicHolidays: null,
      evidenceId: null,
    } satisfies RawCheckoutExtraction["cancellation"]["channel"]);
  const actionTrace =
    raw.deadlineRule.kind === "none"
      ? []
      : [
          {
            clauseEvidenceId: hasEvidence(raw.deadlineRule.evidenceId)
              ? raw.deadlineRule.evidenceId
              : null,
            action: actionForChannel(traceChannel),
            deadline: deadlineValue,
            deadlineStatus: deadline.status,
            proofToKeep: proofForChannel(traceChannel),
          },
        ];

  const status =
    raw.status === "partial" ||
    raw.classification === "unclear" ||
    raw.missingFields.length > 0 ||
    lostEvidence ||
    deadline.status === "needs_input" ||
    deadline.status === "not_computable"
      ? "partial"
      : raw.status;

  return checkoutAnalysisSchema.parse({
    ...raw,
    status,
    findings,
    minimumCommitmentYen,
    advertisedPriceMultiplier,
    deadline,
    actionTrace,
  });
}

export const extractionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "classification",
    "status",
    "merchant",
    "product",
    "advertisedPriceYen",
    "charges",
    "minimumPurchases",
    "autoRenew",
    "referenceEvent",
    "deadlineRule",
    "cancellation",
    "findings",
    "evidence",
    "missingFields",
  ],
  properties: {
    classification: {
      type: "string",
      enum: [
        "pre_purchase_checkout",
        "post_purchase_document",
        "unsupported",
        "unclear",
      ],
    },
    status: {
      type: "string",
      enum: ["complete", "partial", "unsupported"],
    },
    merchant: { type: ["string", "null"] },
    product: { type: ["string", "null"] },
    advertisedPriceYen: {
      anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }],
    },
    charges: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "amountYen", "occurrences", "evidenceId"],
        properties: {
          label: { type: "string" },
          amountYen: { type: "integer", minimum: 0 },
          occurrences: { type: "integer", minimum: 1 },
          evidenceId: { type: "string" },
        },
      },
    },
    minimumPurchases: {
      anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }],
    },
    autoRenew: { type: ["boolean", "null"] },
    referenceEvent: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "date", "evidenceId"],
      properties: {
        kind: {
          type: "string",
          enum: [
            "next_shipment",
            "next_delivery",
            "product_arrival",
            "next_order_confirmation",
            "unknown",
          ],
        },
        date: {
          anyOf: [
            { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            { type: "null" },
          ],
        },
        evidenceId: { type: ["string", "null"] },
      },
    },
    deadlineRule: {
      type: "object",
      additionalProperties: false,
      required: [
        "kind",
        "anchor",
        "offsetValue",
        "offsetUnit",
        "approximate",
        "explicitRoll",
        "dynamicTrigger",
        "evidenceId",
      ],
      properties: {
        kind: {
          type: "string",
          enum: ["relative_date", "dynamic_state", "none"],
        },
        anchor: {
          type: "string",
          enum: [
            "next_shipment",
            "next_delivery",
            "product_arrival",
            "next_order_confirmation",
            "unknown",
          ],
        },
        offsetValue: {
          anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }],
        },
        offsetUnit: {
          type: ["string", "null"],
          enum: ["calendar_days", "calendar_weeks", "business_days", null],
        },
        approximate: { type: "boolean" },
        explicitRoll: {
          type: "string",
          enum: ["previous_business_day", "none", "unknown"],
        },
        dynamicTrigger: { type: ["string", "null"] },
        evidenceId: { type: ["string", "null"] },
      },
    },
    cancellation: {
      type: "object",
      additionalProperties: false,
      required: [
        "method",
        "noticeRequirement",
        "earliestExit",
        "penaltyYen",
        "channel",
      ],
      properties: {
        method: { type: ["string", "null"] },
        noticeRequirement: { type: ["string", "null"] },
        earliestExit: { type: ["string", "null"] },
        penaltyYen: {
          anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }],
        },
        channel: {
          type: "object",
          additionalProperties: false,
          required: [
            "kind",
            "label",
            "required",
            "openWeekdays",
            "opensAt",
            "closesAt",
            "closedOnPublicHolidays",
            "evidenceId",
          ],
          properties: {
            kind: {
              type: "string",
              enum: [
                "phone",
                "web_form",
                "mypage",
                "email",
                "other",
                "unknown",
              ],
            },
            label: { type: ["string", "null"] },
            required: { type: ["boolean", "null"] },
            openWeekdays: {
              anyOf: [
                {
                  type: "array",
                  maxItems: 7,
                  uniqueItems: true,
                  items: { type: "integer", minimum: 1, maximum: 7 },
                },
                { type: "null" },
              ],
            },
            opensAt: {
              anyOf: [
                {
                  type: "string",
                  pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
                },
                { type: "null" },
              ],
            },
            closesAt: {
              anyOf: [
                {
                  type: "string",
                  pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
                },
                { type: "null" },
              ],
            },
            closedOnPublicHolidays: { type: ["boolean", "null"] },
            evidenceId: { type: ["string", "null"] },
          },
        },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "title", "explanation", "evidenceId"],
        properties: {
          type: {
            type: "string",
            enum: [
              "recurring_charge",
              "price_increase",
              "minimum_purchase",
              "restricted_cancellation",
              "cancellation_penalty",
              "deadline",
              "channel_closed",
              "dynamic_deadline",
              "missing_information",
            ],
          },
          title: { type: "string" },
          explanation: { type: "string" },
          evidenceId: { type: ["string", "null"] },
        },
      },
    },
    evidence: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "originalJapanese", "explanationEnglish"],
        properties: {
          id: { type: "string" },
          originalJapanese: { type: "string" },
          explanationEnglish: { type: "string" },
        },
      },
    },
    missingFields: { type: "array", items: { type: "string" } },
  },
} as const;
