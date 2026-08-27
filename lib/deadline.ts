export type DeadlineAnchor =
  | "next_shipment"
  | "next_delivery"
  | "product_arrival"
  | "next_order_confirmation"
  | "unknown";

export type DeadlineRule = {
  kind: "relative_date" | "dynamic_state" | "none";
  anchor: DeadlineAnchor;
  offsetValue: number | null;
  offsetUnit: "calendar_days" | "calendar_weeks" | "business_days" | null;
  approximate: boolean;
  explicitRoll: "previous_business_day" | "none" | "unknown";
  dynamicTrigger: string | null;
  evidenceId: string | null;
};

export type ReferenceEvent = {
  kind: DeadlineAnchor;
  date: string | null;
  evidenceId: string | null;
};

export type ContactChannel = {
  kind: "phone" | "web_form" | "mypage" | "email" | "other" | "unknown";
  label: string | null;
  required: boolean | null;
  openWeekdays: number[] | null;
  opensAt: string | null;
  closesAt: string | null;
  closedOnPublicHolidays: boolean | null;
  evidenceId: string | null;
};

export type DeadlineStep = {
  label: string;
  value: string;
  evidenceId: string | null;
};

export type DeadlineCalculation = {
  status: "exact" | "date_only" | "needs_input" | "not_computable";
  contractualDeadlineDate: string | null;
  reachableDeadlineAt: string | null;
  displayTimezone: "Asia/Tokyo";
  adjustments: string[];
  missingInputs: string[];
  steps: DeadlineStep[];
};

export type CalculateDeadlineInput = {
  rule: DeadlineRule;
  referenceEvent: ReferenceEvent;
  channel: ContactChannel | null;
  publicHolidays?: ReadonlySet<string>;
};

export const JAPAN_PUBLIC_HOLIDAYS_2026: ReadonlySet<string> = new Set([
  "2026-01-01",
  "2026-01-12",
  "2026-02-11",
  "2026-02-23",
  "2026-03-20",
  "2026-04-29",
  "2026-05-03",
  "2026-05-04",
  "2026-05-05",
  "2026-05-06",
  "2026-07-20",
  "2026-08-11",
  "2026-09-21",
  "2026-09-22",
  "2026-09-23",
  "2026-10-12",
  "2026-11-03",
  "2026-11-23",
]);

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 86_400_000;

const ANCHOR_LABELS: Record<DeadlineAnchor, string> = {
  next_shipment: "Next shipment date",
  next_delivery: "Next delivery date",
  product_arrival: "Product arrival date",
  next_order_confirmation: "Next order confirmation date",
  unknown: "Reference date",
};

function emptyResult(
  status: DeadlineCalculation["status"],
  missingInputs: string[],
  steps: DeadlineStep[] = [],
): DeadlineCalculation {
  return {
    status,
    contractualDeadlineDate: null,
    reachableDeadlineAt: null,
    displayTimezone: "Asia/Tokyo",
    adjustments: [],
    missingInputs,
    steps,
  };
}

function parseIsoDate(value: string): Date {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    throw new Error("invalid_iso_date");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error("invalid_iso_date");
  }

  return date;
}

export function isValidIsoDate(value: string): boolean {
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function shiftDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function isoWeekday(date: Date): number {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

function hasUsableCalendar(channel: ContactChannel | null): channel is ContactChannel & {
  openWeekdays: number[];
  closedOnPublicHolidays: boolean;
} {
  return (
    channel !== null &&
    channel.openWeekdays !== null &&
    channel.openWeekdays.length > 0 &&
    channel.closedOnPublicHolidays !== null
  );
}

function isOpenDate(
  date: Date,
  channel: ContactChannel & {
    openWeekdays: number[];
    closedOnPublicHolidays: boolean;
  },
  publicHolidays: ReadonlySet<string>,
): boolean {
  if (!channel.openWeekdays.includes(isoWeekday(date))) {
    return false;
  }

  return !(
    channel.closedOnPublicHolidays && publicHolidays.has(toIsoDate(date))
  );
}

function previousOpenDate(
  date: Date,
  channel: ContactChannel & {
    openWeekdays: number[];
    closedOnPublicHolidays: boolean;
  },
  publicHolidays: ReadonlySet<string>,
  includeStart: boolean,
): Date {
  let candidate = includeStart ? date : shiftDays(date, -1);

  for (let checked = 0; checked < 370; checked += 1) {
    if (isOpenDate(candidate, channel, publicHolidays)) {
      return candidate;
    }
    candidate = shiftDays(candidate, -1);
  }

  throw new Error("business_calendar_has_no_open_day");
}

function subtractBusinessDays(
  date: Date,
  amount: number,
  channel: ContactChannel & {
    openWeekdays: number[];
    closedOnPublicHolidays: boolean;
  },
  publicHolidays: ReadonlySet<string>,
): Date {
  let candidate = date;
  let remaining = amount;

  for (let checked = 0; checked < 1_500 && remaining > 0; checked += 1) {
    candidate = shiftDays(candidate, -1);
    if (isOpenDate(candidate, channel, publicHolidays)) {
      remaining -= 1;
    }
  }

  if (remaining > 0) {
    throw new Error("business_day_offset_out_of_range");
  }

  return candidate;
}

function localJstDateTime(date: Date, time: string): string {
  if (!TIME_PATTERN.test(time)) {
    throw new Error("invalid_local_time");
  }
  return `${toIsoDate(date)}T${time}:00+09:00`;
}

export function calculateDeadline({
  rule,
  referenceEvent,
  channel,
  publicHolidays = new Set<string>(),
}: CalculateDeadlineInput): DeadlineCalculation {
  if (rule.kind === "none") {
    return emptyResult("not_computable", ["Cancellation deadline clause"]);
  }

  if (rule.kind === "dynamic_state") {
    return emptyResult(
      "not_computable",
      ["A calendar date for the dynamic fulfillment trigger"],
      [
        {
          label: "Dynamic trigger",
          value: rule.dynamicTrigger || "Calendar trigger not stated",
          evidenceId: rule.evidenceId,
        },
      ],
    );
  }

  if (rule.approximate) {
    return emptyResult("needs_input", ["Exact cancellation offset"]);
  }

  if (
    rule.anchor === "unknown" ||
    referenceEvent.kind !== rule.anchor ||
    !referenceEvent.date
  ) {
    return emptyResult("needs_input", [ANCHOR_LABELS[rule.anchor]]);
  }

  if (
    rule.offsetValue === null ||
    rule.offsetValue < 1 ||
    rule.offsetUnit === null
  ) {
    return emptyResult("needs_input", ["Exact cancellation offset"]);
  }

  const referenceDate = parseIsoDate(referenceEvent.date);
  const calendar = hasUsableCalendar(channel) ? channel : null;
  const steps: DeadlineStep[] = [
    {
      label: ANCHOR_LABELS[referenceEvent.kind],
      value: referenceEvent.date,
      evidenceId: referenceEvent.evidenceId,
    },
  ];

  let contractualDate: Date;
  if (rule.offsetUnit === "business_days") {
    if (!calendar) {
      return emptyResult("needs_input", ["Merchant business calendar"], steps);
    }
    contractualDate = subtractBusinessDays(
      referenceDate,
      rule.offsetValue,
      calendar,
      publicHolidays,
    );
  } else if (rule.offsetUnit === "calendar_weeks") {
    contractualDate = shiftDays(referenceDate, -rule.offsetValue * 7);
  } else {
    contractualDate = shiftDays(referenceDate, -rule.offsetValue);
  }

  steps.push({
    label:
      rule.offsetUnit === "business_days"
        ? `Minus ${rule.offsetValue} merchant business days`
        : rule.offsetUnit === "calendar_weeks"
          ? `Minus ${rule.offsetValue} calendar weeks`
          : `Minus ${rule.offsetValue} calendar days`,
    value: toIsoDate(contractualDate),
    evidenceId: rule.evidenceId,
  });

  const adjustments: string[] = [];
  if (rule.explicitRoll === "previous_business_day") {
    if (!calendar) {
      return emptyResult(
        "needs_input",
        ["Merchant business calendar for the explicit roll rule"],
        steps,
      );
    }

    const rolledDate = previousOpenDate(
      contractualDate,
      calendar,
      publicHolidays,
      true,
    );
    if (toIsoDate(rolledDate) !== toIsoDate(contractualDate)) {
      adjustments.push(
        `The clause's explicit previous-business-day rule moves ${toIsoDate(contractualDate)} to ${toIsoDate(rolledDate)}.`,
      );
      contractualDate = rolledDate;
      steps.push({
        label: "Explicit previous-business-day roll",
        value: toIsoDate(contractualDate),
        evidenceId: rule.evidenceId,
      });
    }
  }

  const contractualDeadlineDate = toIsoDate(contractualDate);
  if (!channel || !channel.required) {
    return {
      status: "date_only",
      contractualDeadlineDate,
      reachableDeadlineAt: null,
      displayTimezone: "Asia/Tokyo",
      adjustments,
      missingInputs: ["Required cancellation channel and cutoff time"],
      steps,
    };
  }

  if (!channel.closesAt || !TIME_PATTERN.test(channel.closesAt)) {
    return {
      status: "date_only",
      contractualDeadlineDate,
      reachableDeadlineAt: null,
      displayTimezone: "Asia/Tokyo",
      adjustments,
      missingInputs: ["Cancellation channel cutoff time"],
      steps,
    };
  }

  if (!calendar) {
    return {
      status: "date_only",
      contractualDeadlineDate,
      reachableDeadlineAt: null,
      displayTimezone: "Asia/Tokyo",
      adjustments,
      missingInputs: ["Cancellation channel availability calendar"],
      steps,
    };
  }

  const reachableDate = previousOpenDate(
    contractualDate,
    calendar,
    publicHolidays,
    true,
  );
  const reachableDateString = toIsoDate(reachableDate);

  if (reachableDateString !== contractualDeadlineDate) {
    const channelLabel = channel.label || channel.kind.replace("_", " ");
    adjustments.push(
      `The required ${channelLabel.toLowerCase()} channel is closed on ${contractualDeadlineDate}; the latest earlier reachable close is used as a safety cutoff.`,
    );
  }

  const reachableDeadlineAt = localJstDateTime(reachableDate, channel.closesAt);
  steps.push({
    label:
      reachableDateString === contractualDeadlineDate
        ? "Required channel closes"
        : "Last earlier reachable close",
    value: `${reachableDateString} ${channel.closesAt} JST`,
    evidenceId: channel.evidenceId,
  });

  return {
    status: "exact",
    contractualDeadlineDate,
    reachableDeadlineAt,
    displayTimezone: "Asia/Tokyo",
    adjustments,
    missingInputs: [],
    steps,
  };
}
