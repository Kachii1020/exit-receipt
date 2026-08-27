import { describe, expect, it } from "vitest";
import {
  japaneseSparseVector,
  matchClausesLocally,
} from "./clause-matcher";
import { SAMPLE_ANALYSIS, SAMPLE_EXTRACTION, SAMPLE_SPONSOR_ANALYSIS } from "./sample-data";
import {
  applyShisaConflicts,
  fallbackVerification,
} from "./shisa-verification";
import { SPONSOR_STAGES } from "./sponsor-types";
import { buildTraceGraph } from "./trace-graph";

describe("Sponsor pipeline foundations", () => {
  it("builds deterministic sorted Japanese sparse vectors", () => {
    const first = japaneseSparseVector("次回発送予定日の10日前まで");
    const second = japaneseSparseVector("次回発送予定日の10日前まで");

    expect(first).toEqual(second);
    expect(first.indices).toEqual([...first.indices].sort((a, b) => a - b));
    expect(first.indices.length).toBeGreaterThan(4);
  });

  it("finds relevant source-attributed clauses in the local fallback", () => {
    const matches = matchClausesLocally(
      "解約は次回発送予定日の10日前までにお電話ください",
    );

    expect(matches).toHaveLength(3);
    expect(matches.some((match) => match.merchant === "MIRANEST")).toBe(true);
    expect(matches.every((match) => match.sourceUrl.startsWith("https://"))).toBe(true);
  });

  it("lets Shisa veto an extracted premise without inventing a replacement", () => {
    const sanitized = applyShisaConflicts(SAMPLE_EXTRACTION, {
      verdict: "conflict",
      normalizedMeaningEnglish: "The date anchor is unclear.",
      fieldChecks: [
        {
          field: "reference_date",
          status: "conflict",
          reason: "The visible date is not labeled as the next shipment.",
          evidenceFragment: "2026年9月29日",
        },
      ],
      ambiguities: [],
      preservedTokens: ["2026年", "9月", "29日"],
    });

    expect(sanitized.referenceEvent.date).toBeNull();
    expect(sanitized.referenceEvent.evidenceId).toBeNull();
    expect(sanitized.missingFields).toContain("Verified reference date");
  });

  it("creates a complete clause-to-proof graph", () => {
    const graph = buildTraceGraph(SAMPLE_ANALYSIS, [], "test-analysis");

    expect(graph.nodes.map((node) => node.type)).toEqual(
      expect.arrayContaining([
        "Analysis",
        "Evidence",
        "Rule",
        "ReferenceEvent",
        "Deadline",
        "Action",
        "Proof",
      ]),
    );
    expect(graph.edges.map((edge) => edge.type)).toEqual(
      expect.arrayContaining([
        "HAS_EVIDENCE",
        "SUPPORTS",
        "BASED_ON",
        "CALCULATES",
        "REQUIRES",
        "PRODUCES",
      ]),
    );
  });

  it("labels every fixed-sample provider stage as demo data", () => {
    expect(SAMPLE_SPONSOR_ANALYSIS.workflow.map((run) => run.stage)).toEqual(
      SPONSOR_STAGES,
    );
    expect(
      SAMPLE_SPONSOR_ANALYSIS.workflow.every((run) => run.mode === "demo"),
    ).toBe(true);
  });

  it("keeps source numeric tokens in fallback verification", () => {
    const verification = fallbackVerification("10日前 · 平日17:00まで");
    expect(verification.preservedTokens).toEqual(
      expect.arrayContaining(["10日前", "17:00"]),
    );
  });
});
