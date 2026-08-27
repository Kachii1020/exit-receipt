import { z } from "zod";
import { checkoutAnalysisSchema } from "./analysis";

export const SPONSOR_STAGES = [
  "openai_read",
  "qdrant_match",
  "shisa_verify",
  "jst_calculate",
  "neo4j_trace",
] as const;

export const sponsorStageSchema = z.enum(SPONSOR_STAGES);
export const providerModeSchema = z.enum(["live", "fallback", "demo"]);

export const stageRunSchema = z
  .object({
    stage: sponsorStageSchema,
    provider: z.string().min(1),
    status: z.enum(["completed", "fallback", "failed"]),
    mode: providerModeSchema,
    summary: z.string().min(1),
    durationMs: z.number().int().nonnegative(),
  })
  .strict();

export const patternMatchSchema = z
  .object({
    id: z.string().min(1),
    merchant: z.string().min(1),
    sourceUrl: z.string().url(),
    originalJapanese: z.string().min(1),
    normalizedRule: z.string().min(1),
    score: z.number().nonnegative(),
  })
  .strict();

export const verificationFieldSchema = z.enum([
  "deadline_rule",
  "reference_date",
  "cancellation_channel",
  "minimum_purchases",
  "charges",
]);

export const shisaVerificationSchema = z
  .object({
    verdict: z.enum(["confirmed", "conflict", "insufficient"]),
    normalizedMeaningEnglish: z.string(),
    fieldChecks: z.array(
      z
        .object({
          field: verificationFieldSchema,
          status: z.enum(["confirmed", "conflict", "unclear"]),
          reason: z.string().min(1),
          evidenceFragment: z.string().nullable(),
        })
        .strict(),
    ),
    ambiguities: z.array(z.string()),
    preservedTokens: z.array(z.string()),
  })
  .strict();

export const graphNodeSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum([
      "Analysis",
      "Evidence",
      "Rule",
      "PatternMatch",
      "ReferenceEvent",
      "Deadline",
      "Action",
      "Proof",
    ]),
    label: z.string().min(1),
    detail: z.string(),
    sourceUrl: z.string().url().nullable(),
  })
  .strict();

export const graphEdgeSchema = z
  .object({
    id: z.string().min(1),
    from: z.string().min(1),
    to: z.string().min(1),
    type: z.enum([
      "HAS_EVIDENCE",
      "SUPPORTS",
      "SIMILAR_TO",
      "BASED_ON",
      "CALCULATES",
      "REQUIRES",
      "PRODUCES",
    ]),
  })
  .strict();

export const graphTraceSchema = z
  .object({
    analysisId: z.string().min(1),
    source: z.enum(["neo4j", "local", "demo"]),
    transientDeleted: z.boolean(),
    nodes: z.array(graphNodeSchema),
    edges: z.array(graphEdgeSchema),
  })
  .strict();

export const sponsorCheckoutAnalysisSchema = checkoutAnalysisSchema
  .extend({
    pipelineMode: z.enum(["live", "mixed", "demo"]),
    workflow: z.array(stageRunSchema).length(SPONSOR_STAGES.length),
    patternMatches: z.array(patternMatchSchema).max(3),
    shisaVerification: shisaVerificationSchema,
    graphTrace: graphTraceSchema,
  })
  .strict();

export const stageStreamEventSchema = z
  .object({
    type: z.literal("stage"),
    stage: sponsorStageSchema,
    provider: z.string().min(1),
    status: z.enum(["running", "completed", "fallback", "failed"]),
    mode: providerModeSchema,
    summary: z.string().min(1),
    durationMs: z.number().int().nonnegative().nullable(),
  })
  .strict();

export const resultStreamEventSchema = z
  .object({
    type: z.literal("result"),
    analysis: sponsorCheckoutAnalysisSchema,
  })
  .strict();

export const errorStreamEventSchema = z
  .object({
    type: z.literal("error"),
    code: z.string().min(1),
    message: z.string().min(1),
  })
  .strict();

export const pipelineStreamEventSchema = z.discriminatedUnion("type", [
  stageStreamEventSchema,
  resultStreamEventSchema,
  errorStreamEventSchema,
]);

export type StageRun = z.infer<typeof stageRunSchema>;
export type StageStreamEvent = z.infer<typeof stageStreamEventSchema>;
export type PatternMatch = z.infer<typeof patternMatchSchema>;
export type ShisaVerification = z.infer<typeof shisaVerificationSchema>;
export type GraphNode = z.infer<typeof graphNodeSchema>;
export type GraphEdge = z.infer<typeof graphEdgeSchema>;
export type GraphTrace = z.infer<typeof graphTraceSchema>;
export type SponsorCheckoutAnalysis = z.infer<
  typeof sponsorCheckoutAnalysisSchema
>;
export type PipelineStreamEvent = z.infer<typeof pipelineStreamEventSchema>;
