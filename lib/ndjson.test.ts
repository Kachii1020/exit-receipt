import { describe, expect, it, vi } from "vitest";
import { readSponsorStream } from "./ndjson";
import { SAMPLE_SPONSOR_ANALYSIS } from "./sample-data";

describe("readSponsorStream", () => {
  it("parses stage and result records split across chunks", async () => {
    const stage = {
      type: "stage",
      stage: "openai_read",
      provider: "OpenAI",
      status: "completed",
      mode: "live",
      summary: "5 excerpts",
      durationMs: 123,
    } as const;
    const body = `${JSON.stringify(stage)}\n${JSON.stringify({
      type: "result",
      analysis: SAMPLE_SPONSOR_ANALYSIS,
    })}\n`;
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body.slice(0, 19)));
        controller.enqueue(encoder.encode(body.slice(19)));
        controller.close();
      },
    });
    const onStage = vi.fn();

    const result = await readSponsorStream(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      }),
      onStage,
    );

    expect(onStage).toHaveBeenCalledWith(stage);
    expect(result.pipelineMode).toBe("demo");
  });

  it("surfaces streamed public errors", async () => {
    const body = `${JSON.stringify({
      type: "error",
      code: "analysis_failed",
      message: "Retry the analysis.",
    })}\n`;

    await expect(
      readSponsorStream(
        new Response(body, { status: 200 }),
        () => undefined,
      ),
    ).rejects.toThrow("Retry the analysis.");
  });
});
