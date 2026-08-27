# Contract: Deadline Extraction and Calculation

## Boundary

The model may classify and extract only visible facts. It must not subtract dates, count business days, choose a cutoff time, or infer a roll convention. `finalizeAnalysis` validates evidence and calls the pure engine.

## Extraction primitives

```ts
type DeadlineRule = {
  kind: "relative_date" | "dynamic_state" | "none";
  anchor:
    | "next_shipment"
    | "next_delivery"
    | "product_arrival"
    | "next_order_confirmation"
    | "unknown";
  offsetValue: number | null;
  offsetUnit: "calendar_days" | "calendar_weeks" | "business_days" | null;
  approximate: boolean;
  explicitRoll: "previous_business_day" | "none" | "unknown";
  dynamicTrigger: string | null;
  evidenceId: string | null;
};

type ReferenceEvent = {
  kind: DeadlineRule["anchor"];
  date: string | null; // strict YYYY-MM-DD
  evidenceId: string | null;
};

type ContactChannel = {
  kind: "phone" | "web_form" | "mypage" | "email" | "other" | "unknown";
  label: string | null;
  required: boolean | null;
  openWeekdays: number[] | null; // ISO Monday=1 ... Sunday=7
  opensAt: string | null; // HH:mm
  closesAt: string | null; // HH:mm
  closedOnPublicHolidays: boolean | null;
  evidenceId: string | null;
};
```

## Calculation output

```ts
type DeadlineCalculation = {
  status: "exact" | "date_only" | "needs_input" | "not_computable";
  contractualDeadlineDate: string | null;
  reachableDeadlineAt: string | null; // ISO local datetime, Asia/Tokyo
  displayTimezone: "Asia/Tokyo";
  adjustments: string[];
  missingInputs: string[];
  steps: Array<{ label: string; value: string; evidenceId: string | null }>;
};
```

## Invariants

- Invalid ISO dates throw during schema validation.
- `relative_date` requires matching reference kind/date, a positive offset, and an offset unit.
- `business_days` requires an explicit usable channel/business calendar.
- `approximate: true` never returns `exact` or `date_only`.
- An explicit previous-business-day roll affects the contractual date; mere channel closure does not.
- A known closing time on the contractual date yields an exact reachable timestamp.
- If the required channel is closed on the contractual date, the latest earlier open day's closing time is returned and explained as a safety adjustment.
- Without a visible cutoff time, output is `date_only` even for a 24-hour web channel.
- National holidays affect a calendar only when `closedOnPublicHolidays` is explicitly `true`.
- Every step based on extracted text carries its evidence ID.
