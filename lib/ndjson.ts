import {
  pipelineStreamEventSchema,
  type SponsorCheckoutAnalysis,
  type StageStreamEvent,
} from "./sponsor-types";

export async function readSponsorStream(
  response: Response,
  onStage: (event: StageStreamEvent) => void,
): Promise<SponsorCheckoutAnalysis> {
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "message" in payload
        ? String(payload.message)
        : "Analysis failed. Please retry.";
    throw new Error(message);
  }
  if (!response.body) throw new Error("The analysis stream was unavailable.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: SponsorCheckoutAnalysis | null = null;

  const consumeLine = (line: string) => {
    if (!line.trim()) return;
    const event = pipelineStreamEventSchema.parse(JSON.parse(line));
    if (event.type === "stage") onStage(event);
    if (event.type === "result") result = event.analysis;
    if (event.type === "error") throw new Error(event.message);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    lines.forEach(consumeLine);
  }
  buffer += decoder.decode();
  consumeLine(buffer);

  if (!result) throw new Error("The analysis ended without a validated result.");
  return result;
}
