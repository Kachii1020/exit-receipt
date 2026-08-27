import { finalizeAnalysis, type RawCheckoutExtraction } from "./analysis";
import { sponsorCheckoutAnalysisSchema } from "./sponsor-types";
import { buildTraceGraph } from "./trace-graph";

export const SAMPLE_EXTRACTION: RawCheckoutExtraction = {
  classification: "pre_purchase_checkout",
  status: "complete",
  merchant: "URUOI LAB",
  product: "潤い美容クリーム 定期コース",
  advertisedPriceYen: 980,
  charges: [
    {
      label: "Today",
      amountYen: 980,
      occurrences: 1,
      evidenceId: "ev-first-price",
    },
    {
      label: "Deliveries 2–4",
      amountYen: 5880,
      occurrences: 3,
      evidenceId: "ev-later-price",
    },
  ],
  minimumPurchases: 4,
  autoRenew: true,
  referenceEvent: {
    kind: "next_shipment",
    date: "2026-09-29",
    evidenceId: "ev-next-shipment",
  },
  deadlineRule: {
    kind: "relative_date",
    anchor: "next_shipment",
    offsetValue: 10,
    offsetUnit: "calendar_days",
    approximate: false,
    explicitRoll: "none",
    dynamicTrigger: null,
    evidenceId: "ev-cancel",
  },
  cancellation: {
    method: "Phone only · weekdays 10:00–17:00",
    noticeRequirement: "At least 10 days before the next shipment",
    earliestExit: "After receiving delivery 4",
    penaltyYen: null,
    channel: {
      kind: "phone",
      label: "Phone",
      required: true,
      openWeekdays: [1, 2, 3, 4, 5],
      opensAt: "10:00",
      closesAt: "17:00",
      closedOnPublicHolidays: true,
      evidenceId: "ev-cancel",
    },
  },
  findings: [
    {
      type: "recurring_charge",
      title: "Recurring purchase, not a one-time ¥980 order",
      explanation:
        "The course continues automatically after the first delivery.",
      evidenceId: "ev-minimum",
    },
    {
      type: "price_increase",
      title: "The price rises to ¥5,880",
      explanation: "Deliveries 2 through 4 cost six times the first payment.",
      evidenceId: "ev-later-price",
    },
    {
      type: "minimum_purchase",
      title: "Four deliveries are required",
      explanation:
        "Cancellation is not available until four deliveries are received.",
      evidenceId: "ev-minimum",
    },
    {
      type: "restricted_cancellation",
      title: "Phone only, with 10 days’ notice",
      explanation:
        "Cancellation requires a weekday phone call before the stated cutoff.",
      evidenceId: "ev-cancel",
    },
    {
      type: "channel_closed",
      title: "The contractual date lands on Saturday",
      explanation:
        "The phone line is closed, so the last reachable close is Friday at 17:00 JST.",
      evidenceId: "ev-cancel",
    },
  ],
  evidence: [
    {
      id: "ev-first-price",
      originalJapanese: "初回限定 980円（税込・送料無料）",
      explanationEnglish: "First delivery is ¥980 including tax and shipping.",
    },
    {
      id: "ev-later-price",
      originalJapanese: "2回目以降 5,880円（税込）",
      explanationEnglish: "Every delivery after the first costs ¥5,880.",
    },
    {
      id: "ev-minimum",
      originalJapanese: "本商品は4回の受け取りをお約束いただく定期コースです。",
      explanationEnglish:
        "This subscription course requires accepting four deliveries.",
    },
    {
      id: "ev-cancel",
      originalJapanese:
        "解約は次回発送予定日の10日前までにお電話ください。受付時間 平日10:00〜17:00",
      explanationEnglish:
        "Cancellation is by phone at least 10 days before shipment, weekdays only.",
    },
    {
      id: "ev-next-shipment",
      originalJapanese: "次回発送予定日：2026年9月29日",
      explanationEnglish: "The next shipment is scheduled for September 29, 2026.",
    },
  ],
  missingFields: [],
};

export const SAMPLE_ANALYSIS = finalizeAnalysis(SAMPLE_EXTRACTION);

const SAMPLE_PATTERN_MATCHES = [
  {
    id: "dankatsu-shipment-roll",
    merchant: "DANKATSU",
    sourceUrl: "https://dankatsu-official.jp/info/law_info",
    originalJapanese:
      "次回発送予定日の7日前（該当日が土日祝日の場合は前営業日）まで",
    normalizedRule:
      "next shipment minus 7 calendar days with explicit previous-business-day roll",
    score: 0.73,
  },
  {
    id: "miranest-delivery-10d",
    merchant: "MIRANEST",
    sourceUrl: "https://www.miranest.jp/repeat_guide/",
    originalJapanese: "次回お届け予定日の10日前までにお電話ください",
    normalizedRule: "next delivery minus 10 calendar days via phone",
    score: 0.68,
  },
  {
    id: "ajinomoto-delivery-7d",
    merchant: "Ajinomoto Direct",
    sourceUrl:
      "https://direct.ajinomoto.co.jp/sp/faq/detail/?faq_id=regular02&faq_seq=15810",
    originalJapanese: "次回お届け予定日の7日前までにお手続きください",
    normalizedRule: "next delivery minus 7 calendar days",
    score: 0.54,
  },
] as const;

const sampleGraph = buildTraceGraph(
  SAMPLE_ANALYSIS,
  [...SAMPLE_PATTERN_MATCHES],
  "demo-sep18",
);

export const SAMPLE_SPONSOR_ANALYSIS = sponsorCheckoutAnalysisSchema.parse({
  ...SAMPLE_ANALYSIS,
  pipelineMode: "demo",
  workflow: [
    {
      stage: "openai_read",
      provider: "OpenAI",
      status: "completed",
      mode: "demo",
      summary: "5 source excerpts · pre purchase checkout",
      durationMs: 1820,
    },
    {
      stage: "qdrant_match",
      provider: "Qdrant",
      status: "completed",
      mode: "demo",
      summary: "3 matches · closest: DANKATSU",
      durationMs: 420,
    },
    {
      stage: "shisa_verify",
      provider: "Shisa",
      status: "completed",
      mode: "demo",
      summary: "CONFIRMED · 3 field checks",
      durationMs: 960,
    },
    {
      stage: "jst_calculate",
      provider: "EXIT JST Engine",
      status: "completed",
      mode: "demo",
      summary: "2026-09-18T17:00:00+09:00 · deterministic, no AI math",
      durationMs: 2,
    },
    {
      stage: "neo4j_trace",
      provider: "Neo4j",
      status: "completed",
      mode: "demo",
      summary: `${sampleGraph.nodes.length} nodes · ${sampleGraph.edges.length} links · demo data`,
      durationMs: 170,
    },
  ],
  patternMatches: SAMPLE_PATTERN_MATCHES,
  shisaVerification: {
    verdict: "confirmed",
    normalizedMeaningEnglish:
      "Cancel by phone no later than 10 days before the next shipment. Reception hours are weekdays 10:00–17:00.",
    fieldChecks: [
      {
        field: "deadline_rule",
        status: "confirmed",
        reason: "10日前 clearly anchors the notice to the next shipment.",
        evidenceFragment: "次回発送予定日の10日前まで",
      },
      {
        field: "reference_date",
        status: "confirmed",
        reason: "The screenshot shows the full next-shipment date.",
        evidenceFragment: "2026年9月29日",
      },
      {
        field: "cancellation_channel",
        status: "confirmed",
        reason: "The clause explicitly requires a phone call during weekday hours.",
        evidenceFragment: "お電話ください。受付時間 平日10:00〜17:00",
      },
    ],
    ambiguities: [],
    preservedTokens: ["10日前", "10:00", "17:00"],
  },
  graphTrace: {
    ...sampleGraph,
    source: "demo",
    transientDeleted: false,
  },
});

export const POST_PURCHASE_TIMELINE = [
  {
    when: "Within 24 hours",
    cost: "¥0",
    label: "Free cancellation window",
  },
  {
    when: "After ticketing",
    cost: "¥1,100",
    label: "Handling fee begins",
  },
  {
    when: "Day of travel",
    cost: "¥8,400",
    label: "Full fare at risk",
  },
] as const;
