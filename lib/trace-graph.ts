import type { CheckoutAnalysis } from "./analysis";
import {
  graphTraceSchema,
  type GraphEdge,
  type GraphNode,
  type GraphTrace,
  type PatternMatch,
} from "./sponsor-types";

function addEdge(
  edges: GraphEdge[],
  from: string,
  to: string,
  type: GraphEdge["type"],
) {
  edges.push({ id: `${from}-${type}-${to}`, from, to, type });
}

export function buildTraceGraph(
  analysis: CheckoutAnalysis,
  matches: PatternMatch[],
  analysisId: string,
): GraphTrace {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const ruleEvidence = analysis.deadlineRule.evidenceId
    ? analysis.evidence.find(
        (item) => item.id === analysis.deadlineRule.evidenceId,
      )
    : null;
  const trace = analysis.actionTrace[0];

  nodes.push({
    id: "analysis",
    type: "Analysis",
    label: "Checkout analysis",
    detail: `${analysis.merchant || "Unknown merchant"} · ${analysis.product || "Unknown product"}`,
    sourceUrl: null,
  });
  nodes.push({
    id: "evidence",
    type: "Evidence",
    label: "Original Japanese",
    detail: ruleEvidence?.originalJapanese || "Source clause not found",
    sourceUrl: null,
  });
  addEdge(edges, "analysis", "evidence", "HAS_EVIDENCE");

  nodes.push({
    id: "rule",
    type: "Rule",
    label:
      analysis.deadlineRule.kind === "relative_date"
        ? `${analysis.deadlineRule.offsetValue || "?"} ${analysis.deadlineRule.offsetUnit || "units"} before`
        : analysis.deadlineRule.dynamicTrigger || "Rule not computable",
    detail: JSON.stringify({
      kind: analysis.deadlineRule.kind,
      anchor: analysis.deadlineRule.anchor,
      explicitRoll: analysis.deadlineRule.explicitRoll,
    }),
    sourceUrl: null,
  });
  addEdge(edges, "evidence", "rule", "SUPPORTS");

  for (const [index, match] of matches.entries()) {
    const id = `pattern-${index + 1}`;
    nodes.push({
      id,
      type: "PatternMatch",
      label: match.merchant,
      detail: match.originalJapanese,
      sourceUrl: match.sourceUrl,
    });
    addEdge(edges, "rule", id, "SIMILAR_TO");
  }

  nodes.push({
    id: "reference",
    type: "ReferenceEvent",
    label: analysis.referenceEvent.kind.replaceAll("_", " "),
    detail: analysis.referenceEvent.date || "Reference date not found",
    sourceUrl: null,
  });
  addEdge(edges, "rule", "reference", "BASED_ON");

  nodes.push({
    id: "deadline",
    type: "Deadline",
    label: analysis.deadline.reachableDeadlineAt ||
      analysis.deadline.contractualDeadlineDate ||
      "No exact deadline",
    detail: analysis.deadline.adjustments.join(" "),
    sourceUrl: null,
  });
  addEdge(edges, "reference", "deadline", "CALCULATES");

  nodes.push({
    id: "action",
    type: "Action",
    label: trace?.action || "Confirm the cancellation path",
    detail: analysis.cancellation.noticeRequirement || "",
    sourceUrl: null,
  });
  addEdge(edges, "deadline", "action", "REQUIRES");

  nodes.push({
    id: "proof",
    type: "Proof",
    label: "Evidence to keep",
    detail:
      trace?.proofToKeep.join(" · ") ||
      "Keep a dated record of the cancellation attempt",
    sourceUrl: null,
  });
  addEdge(edges, "action", "proof", "PRODUCES");

  return graphTraceSchema.parse({
    analysisId,
    source: "local",
    transientDeleted: false,
    nodes,
    edges,
  });
}
