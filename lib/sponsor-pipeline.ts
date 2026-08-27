import { randomUUID } from "node:crypto";
import { finalizeAnalysis, type RawCheckoutExtraction } from "./analysis";
import {
  matchClausesLocally,
  matchClausesWithQdrant,
} from "./clause-matcher";
import { persistTraceWithNeo4j } from "./neo4j-trace";
import { extractCheckoutImage } from "./openai-analysis";
import {
  applyShisaConflicts,
  fallbackVerification,
  verifyWithShisa,
} from "./shisa-verification";
import type { SponsorConfig } from "./sponsor-config";
import {
  sponsorCheckoutAnalysisSchema,
  stageRunSchema,
  stageStreamEventSchema,
  type PatternMatch,
  type SponsorCheckoutAnalysis,
  type StageRun,
  type StageStreamEvent,
} from "./sponsor-types";
import { buildTraceGraph } from "./trace-graph";

export type StageEmitter = (event: StageStreamEvent) => void;

const PROVIDERS = {
  openai_read: "OpenAI",
  qdrant_match: "Qdrant",
  shisa_verify: "Shisa",
  jst_calculate: "EXIT JST Engine",
  neo4j_trace: "Neo4j",
} as const;

function now() {
  return performance.now();
}

function duration(startedAt: number) {
  return Math.max(0, Math.round(now() - startedAt));
}

function providerErrorDetails(error: unknown) {
  if (!(error instanceof Error)) {
    return { message: "unknown_provider_error" };
  }

  const apiError = error as Error & {
    status?: number;
    code?: string;
    param?: string;
    type?: string;
  };

  return {
    name: apiError.name,
    message: apiError.message,
    status: apiError.status,
    code: apiError.code,
    param: apiError.param,
    type: apiError.type,
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("provider_timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function sourceClause(extraction: RawCheckoutExtraction): string {
  const preferredId = extraction.deadlineRule.evidenceId;
  const preferred = preferredId
    ? extraction.evidence.find((item) => item.id === preferredId)
    : null;
  return (
    preferred?.originalJapanese ||
    extraction.evidence.map((item) => item.originalJapanese).join(" ")
  );
}

function begin(
  stage: keyof typeof PROVIDERS,
  emit: StageEmitter,
): number {
  emit(
    stageStreamEventSchema.parse({
      type: "stage",
      stage,
      provider: PROVIDERS[stage],
      status: "running",
      mode: "live",
      summary: `${PROVIDERS[stage]} is working…`,
      durationMs: null,
    }),
  );
  return now();
}

function finish(
  workflow: StageRun[],
  emit: StageEmitter,
  stage: keyof typeof PROVIDERS,
  mode: StageRun["mode"],
  summary: string,
  startedAt: number,
) {
  const run = stageRunSchema.parse({
    stage,
    provider: PROVIDERS[stage],
    status: mode === "fallback" ? "fallback" : "completed",
    mode,
    summary,
    durationMs: duration(startedAt),
  });
  workflow.push(run);
  emit(stageStreamEventSchema.parse({ type: "stage", ...run }));
}

export async function runSponsorPipeline(
  image: Buffer,
  mimeType: string,
  config: SponsorConfig,
  emit: StageEmitter,
): Promise<SponsorCheckoutAnalysis> {
  const workflow: StageRun[] = [];

  const openAiStarted = begin("openai_read", emit);
  let extraction: RawCheckoutExtraction;
  try {
    extraction = await withTimeout(
      extractCheckoutImage(image, mimeType, config.openAiApiKey),
      15_000,
    );
    finish(
      workflow,
      emit,
      "openai_read",
      "live",
      `${extraction.evidence.length} source excerpts · ${extraction.classification.replaceAll("_", " ")}`,
      openAiStarted,
    );
  } catch (error) {
    console.error("[openai_read] image extraction failed", providerErrorDetails(error));
    const failed = stageRunSchema.parse({
      stage: "openai_read",
      provider: PROVIDERS.openai_read,
      status: "failed",
      mode: "live",
      summary: "Image extraction failed; no partial deadline was produced.",
      durationMs: duration(openAiStarted),
    });
    emit(stageStreamEventSchema.parse({ type: "stage", ...failed }));
    throw error;
  }

  const clause = sourceClause(extraction);
  const qdrantStarted = begin("qdrant_match", emit);
  let matches: PatternMatch[];
  try {
    if (!clause || !config.qdrant.url || !config.qdrant.apiKey) {
      throw new Error("qdrant_not_configured");
    }
    const qdrantResult = await withTimeout(
      matchClausesWithQdrant(clause, {
        url: config.qdrant.url,
        apiKey: config.qdrant.apiKey,
        collection: config.qdrant.collection,
        openAiApiKey: config.openAiApiKey,
      }),
      8_000,
    );
    matches = qdrantResult.matches;
    finish(
      workflow,
      emit,
      "qdrant_match",
      "live",
      matches[0]
        ? `${matches.length} ${qdrantResult.retrievalMode} matches · closest: ${matches[0].merchant}`
        : "No comparable clause found",
      qdrantStarted,
    );
  } catch {
    matches = clause ? matchClausesLocally(clause) : [];
    finish(
      workflow,
      emit,
      "qdrant_match",
      "fallback",
      matches[0]
        ? `Local corpus match · closest: ${matches[0].merchant}`
        : "No source clause available to match",
      qdrantStarted,
    );
  }

  const shisaStarted = begin("shisa_verify", emit);
  let verification;
  try {
    if (!clause || !config.shisa.apiKey) {
      throw new Error("shisa_not_configured");
    }
    verification = await withTimeout(
      verifyWithShisa(
        clause,
        extraction,
        matches,
        config.shisa.apiKey,
        config.shisa.model,
      ),
      12_000,
    );
    finish(
      workflow,
      emit,
      "shisa_verify",
      "live",
      `${verification.verdict.toUpperCase()} · ${verification.fieldChecks.length} field checks`,
      shisaStarted,
    );
  } catch {
    verification = fallbackVerification(clause);
    finish(
      workflow,
      emit,
      "shisa_verify",
      "fallback",
      "Source-backed OpenAI facts retained; Shisa verification unavailable",
      shisaStarted,
    );
  }

  const calculateStarted = begin("jst_calculate", emit);
  const verifiedExtraction = applyShisaConflicts(extraction, verification);
  const analysis = finalizeAnalysis(verifiedExtraction);
  const deadlineSummary =
    analysis.deadline.reachableDeadlineAt ||
    analysis.deadline.contractualDeadlineDate ||
    analysis.deadline.status.replaceAll("_", " ");
  finish(
    workflow,
    emit,
    "jst_calculate",
    "live",
    `${deadlineSummary} · deterministic, no AI math`,
    calculateStarted,
  );

  const neo4jStarted = begin("neo4j_trace", emit);
  const localGraph = buildTraceGraph(analysis, matches, randomUUID());
  let graphTrace = localGraph;
  try {
    if (
      !config.neo4j.uri ||
      !config.neo4j.username ||
      !config.neo4j.password
    ) {
      throw new Error("neo4j_not_configured");
    }
    graphTrace = await persistTraceWithNeo4j(localGraph, {
      uri: config.neo4j.uri,
      username: config.neo4j.username,
      password: config.neo4j.password,
      database: config.neo4j.database,
    });
    finish(
      workflow,
      emit,
      "neo4j_trace",
      "live",
      `${graphTrace.nodes.length} nodes · ${graphTrace.edges.length} links · deleted after read`,
      neo4jStarted,
    );
  } catch {
    finish(
      workflow,
      emit,
      "neo4j_trace",
      "fallback",
      `${localGraph.nodes.length} nodes · local trace, nothing persisted`,
      neo4jStarted,
    );
  }

  return sponsorCheckoutAnalysisSchema.parse({
    ...analysis,
    pipelineMode: workflow.every((run) => run.mode === "live")
      ? "live"
      : "mixed",
    workflow,
    patternMatches: matches,
    shisaVerification: verification,
    graphTrace,
  });
}
