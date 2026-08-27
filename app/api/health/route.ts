import { sponsorReadiness } from "@/lib/sponsor-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(sponsorReadiness(), {
    headers: { "Cache-Control": "no-store" },
  });
}
