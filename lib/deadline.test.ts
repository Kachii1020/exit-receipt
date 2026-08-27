import { describe, expect, it } from "vitest";
import {
  JAPAN_PUBLIC_HOLIDAYS_2026,
  calculateDeadline,
  type ContactChannel,
  type DeadlineRule,
  type ReferenceEvent,
} from "./deadline";

const calendarRule = (
  overrides: Partial<DeadlineRule> = {},
): DeadlineRule => ({
  kind: "relative_date",
  anchor: "next_delivery",
  offsetValue: 7,
  offsetUnit: "calendar_days",
  approximate: false,
  explicitRoll: "none",
  dynamicTrigger: null,
  evidenceId: "ev-rule",
  ...overrides,
});

const reference = (
  date: string | null,
  kind: ReferenceEvent["kind"] = "next_delivery",
): ReferenceEvent => ({ kind, date, evidenceId: "ev-reference" });

const phone = (
  overrides: Partial<ContactChannel> = {},
): ContactChannel => ({
  kind: "phone",
  label: "Phone",
  required: true,
  openWeekdays: [1, 2, 3, 4, 5],
  opensAt: "10:00",
  closesAt: "17:00",
  closedOnPublicHolidays: true,
  evidenceId: "ev-channel",
  ...overrides,
});

describe("calculateDeadline", () => {
  it("turns the composite sample into the last reachable JST timestamp", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        anchor: "next_shipment",
        offsetValue: 10,
      }),
      referenceEvent: reference("2026-09-29", "next_shipment"),
      channel: phone(),
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result).toMatchObject({
      status: "exact",
      contractualDeadlineDate: "2026-09-19",
      reachableDeadlineAt: "2026-09-18T17:00:00+09:00",
    });
    expect(result.adjustments).toContain(
      "The required phone channel is closed on 2026-09-19; the latest earlier reachable close is used as a safety cutoff.",
    );
  });

  it("handles Rohto-style next-delivery calendar days without inventing a time", () => {
    const result = calculateDeadline({
      rule: calendarRule(),
      referenceEvent: reference("2026-10-20"),
      channel: {
        kind: "web_form",
        label: "Contact form",
        required: true,
        openWeekdays: [1, 2, 3, 4, 5, 6, 7],
        opensAt: null,
        closesAt: null,
        closedOnPublicHolidays: false,
        evidenceId: "ev-channel",
      },
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result).toMatchObject({
      status: "date_only",
      contractualDeadlineDate: "2026-10-13",
      reachableDeadlineAt: null,
    });
  });

  it("handles an est-style previous-day order-confirmation rule", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        anchor: "next_order_confirmation",
        offsetValue: 1,
      }),
      referenceEvent: reference(
        "2026-09-30",
        "next_order_confirmation",
      ),
      channel: null,
    });

    expect(result.contractualDeadlineDate).toBe("2026-09-29");
    expect(result.status).toBe("date_only");
  });

  it("handles a LOHACO-style 11-calendar-day deadline", () => {
    const result = calculateDeadline({
      rule: calendarRule({ offsetValue: 11 }),
      referenceEvent: reference("2026-10-20"),
      channel: null,
    });

    expect(result.contractualDeadlineDate).toBe("2026-10-09");
  });

  it("keeps two-week clauses as weeks until deterministic calculation", () => {
    const result = calculateDeadline({
      rule: calendarRule({ offsetValue: 2, offsetUnit: "calendar_weeks" }),
      referenceEvent: reference("2026-10-20"),
      channel: null,
    });

    expect(result.contractualDeadlineDate).toBe("2026-10-06");
    expect(result.steps[1]?.label).toBe("Minus 2 calendar weeks");
  });

  it("requires a merchant calendar for Dr. Hauschka-style business days", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        anchor: "product_arrival",
        offsetValue: 10,
        offsetUnit: "business_days",
      }),
      referenceEvent: reference("2026-09-29", "product_arrival"),
      channel: null,
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result).toMatchObject({
      status: "needs_input",
      contractualDeadlineDate: null,
      reachableDeadlineAt: null,
    });
    expect(result.missingInputs).toContain("Merchant business calendar");
  });

  it("counts merchant business days when the calendar is explicit", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        anchor: "product_arrival",
        offsetValue: 10,
        offsetUnit: "business_days",
      }),
      referenceEvent: reference("2026-09-29", "product_arrival"),
      channel: phone({ closesAt: null }),
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result.contractualDeadlineDate).toBe("2026-09-10");
    expect(result.status).toBe("date_only");
  });

  it("applies an explicit previous-business-day roll across Silver Week", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        anchor: "next_shipment",
        explicitRoll: "previous_business_day",
      }),
      referenceEvent: reference("2026-09-29", "next_shipment"),
      channel: phone({ closesAt: null }),
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result.contractualDeadlineDate).toBe("2026-09-18");
    expect(result.status).toBe("date_only");
    expect(result.adjustments[0]).toContain("explicit previous-business-day");
  });

  it("finds the prior Saturday for a phone line closed Sundays and holidays", () => {
    const result = calculateDeadline({
      rule: calendarRule({ offsetValue: 10 }),
      referenceEvent: reference("2026-09-30"),
      channel: phone({ openWeekdays: [1, 2, 3, 4, 5, 6], closesAt: "18:00" }),
      publicHolidays: JAPAN_PUBLIC_HOLIDAYS_2026,
    });

    expect(result.contractualDeadlineDate).toBe("2026-09-20");
    expect(result.reachableDeadlineAt).toBe("2026-09-19T18:00:00+09:00");
  });

  it("refuses dynamic shipment-preparation triggers", () => {
    const result = calculateDeadline({
      rule: calendarRule({
        kind: "dynamic_state",
        anchor: "unknown",
        offsetValue: null,
        offsetUnit: null,
        dynamicTrigger: "発送準備に入る前",
      }),
      referenceEvent: reference(null, "unknown"),
      channel: null,
    });

    expect(result.status).toBe("not_computable");
    expect(result.contractualDeadlineDate).toBeNull();
  });

  it("refuses approximate offsets and missing reference dates", () => {
    const approximate = calculateDeadline({
      rule: calendarRule({ approximate: true }),
      referenceEvent: reference("2026-10-20"),
      channel: null,
    });
    const missingReference = calculateDeadline({
      rule: calendarRule(),
      referenceEvent: reference(null),
      channel: null,
    });

    expect(approximate.status).toBe("needs_input");
    expect(approximate.contractualDeadlineDate).toBeNull();
    expect(missingReference.missingInputs).toContain("Next delivery date");
  });
});
