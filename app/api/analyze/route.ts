import { NextResponse } from "next/server";
import { getSponsorConfig } from "@/lib/sponsor-config";
import { runSponsorPipeline } from "@/lib/sponsor-pipeline";
import { errorStreamEventSchema } from "@/lib/sponsor-types";
import { validateImageUpload } from "@/lib/upload";

export const runtime = "nodejs";
export const maxDuration = 60;

const ERROR_MESSAGES = {
  missing_file: "Choose one checkout image.",
  unsupported_type: "Only JPEG, PNG, and WebP images are supported.",
  file_too_large: "The compressed image must be 3 MB or smaller.",
} as const;

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        code: "live_analysis_unavailable",
        message:
          "Live analysis is not configured. Use the verified SEP 18 deadline sample.",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { code: "invalid_form", message: "Upload one image and try again." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const candidate = formData.get("image");
  const image = candidate instanceof File ? candidate : null;
  const validation = validateImageUpload(image);
  if (!validation.ok || !image) {
    return NextResponse.json(
      {
        code: validation.ok ? "missing_file" : validation.code,
        message: validation.ok
          ? ERROR_MESSAGES.missing_file
          : ERROR_MESSAGES[validation.code],
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const bytes = Buffer.from(await image.arrayBuffer());
    const config = getSponsorConfig();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (payload: unknown) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        void runSponsorPipeline(bytes, image.type, config, send)
          .then((analysis) => send({ type: "result", analysis }))
          .catch(() =>
            send(
              errorStreamEventSchema.parse({
                type: "error",
                code: "analysis_failed",
                message:
                  "We could not validate this analysis. No partial prices or dates were shown. Please retry.",
              }),
            ),
          )
          .finally(() => controller.close());
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      {
        code: "analysis_failed",
        message:
          "We could not validate this analysis. No partial prices were shown. Please retry.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
