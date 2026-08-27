import { describe, expect, it } from "vitest";
import { finalizeAnalysis, rawCheckoutExtractionSchema } from "./analysis";
import { SAMPLE_ANALYSIS, SAMPLE_EXTRACTION } from "./sample-data";

describe("finalizeAnalysis", () => {
  it("calculates the fixed sample commitment on the server", () => {
    expect(SAMPLE_ANALYSIS.minimumCommitmentYen).toBe(18_620);
    expect(SAMPLE_ANALYSIS.advertisedPriceMultiplier).toBe(19);
  });

  it("calculates the sample deadline separately from model extraction", () => {
    expect(SAMPLE_ANALYSIS.deadline).toMatchObject({
      status: "exact",
      contractualDeadlineDate: "2026-09-19",
      reachableDeadlineAt: "2026-09-18T17:00:00+09:00",
    });
    expect(SAMPLE_ANALYSIS.actionTrace[0]).toMatchObject({
      clauseEvidenceId: "ev-cancel",
      deadlineStatus: "exact",
    });
  });

  it("does not calculate an incomplete commitment", () => {
    const partial = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      status: "partial",
      minimumPurchases: null,
      missingFields: ["Minimum purchase count"],
    });

    expect(partial.minimumCommitmentYen).toBeNull();
    expect(partial.advertisedPriceMultiplier).toBeNull();
    expect(partial.status).toBe("partial");
  });

  it("does not calculate charges that lack source evidence", () => {
    const missingEvidence = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      evidence: SAMPLE_EXTRACTION.evidence.filter(
        (item) => item.id !== "ev-later-price",
      ),
    });

    expect(missingEvidence.minimumCommitmentYen).toBeNull();
  });

  it("downgrades an uncited warning to missing information", () => {
    const result = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      findings: [
        {
          type: "restricted_cancellation",
          title: "Unverified warning",
          explanation: "No quote supports this.",
          evidenceId: "does-not-exist",
        },
      ],
    });

    expect(result.status).toBe("partial");
    expect(result.findings[0]).toMatchObject({
      type: "missing_information",
      evidenceId: null,
    });
  });

  it("hides numeric terms for a post-purchase document", () => {
    const result = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      classification: "post_purchase_document",
      status: "unsupported",
    });

    expect(result.status).toBe("unsupported");
    expect(result.charges).toEqual([]);
    expect(result.minimumCommitmentYen).toBeNull();
    expect(result.deadline.status).toBe("not_computable");
    expect(result.actionTrace).toEqual([]);
  });

  it("does not invent a deadline when the reference date is missing", () => {
    const result = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      status: "partial",
      referenceEvent: {
        ...SAMPLE_EXTRACTION.referenceEvent,
        date: null,
        evidenceId: null,
      },
      missingFields: ["Next shipment date"],
    });

    expect(result.deadline.status).toBe("needs_input");
    expect(result.deadline.contractualDeadlineDate).toBeNull();
    expect(result.deadline.reachableDeadlineAt).toBeNull();
  });

  it("removes exact channel timing when its evidence is missing", () => {
    const result = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      cancellation: {
        ...SAMPLE_EXTRACTION.cancellation,
        channel: {
          ...SAMPLE_EXTRACTION.cancellation.channel,
          evidenceId: "ev-does-not-exist",
        },
      },
    });

    expect(result.status).toBe("partial");
    expect(result.deadline.status).toBe("date_only");
    expect(result.deadline.contractualDeadlineDate).toBe("2026-09-19");
    expect(result.deadline.reachableDeadlineAt).toBeNull();
    expect(result.actionTrace[0]?.action).toBe(
      "Confirm the cancellation channel before buying",
    );
  });

  it("classifies shipment preparation as non-calendar logic", () => {
    const result = finalizeAnalysis({
      ...SAMPLE_EXTRACTION,
      status: "partial",
      referenceEvent: { kind: "unknown", date: null, evidenceId: null },
      deadlineRule: {
        kind: "dynamic_state",
        anchor: "unknown",
        offsetValue: null,
        offsetUnit: null,
        approximate: false,
        explicitRoll: "none",
        dynamicTrigger: "発送準備に入る前",
        evidenceId: "ev-cancel",
      },
      missingFields: ["Calendar deadline"],
    });

    expect(result.deadline.status).toBe("not_computable");
    expect(result.deadline.steps[0]?.value).toBe("発送準備に入る前");
  });

  it("rejects schema-invalid model output", () => {
    expect(() =>
      rawCheckoutExtractionSchema.parse({
        classification: "pre_purchase_checkout",
        status: "complete",
      }),
    ).toThrow();
  });
});
