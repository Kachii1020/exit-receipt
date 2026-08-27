# Feature Specification: EXIT RECEIPT Deadline Engine

**Status**: Implemented  
**Input**: User pivot on 2026-08-27: keep the deterministic pre-purchase deadline engine and expose a real five-stage Sponsor AI workflow.

## Problem and outcome

Japanese recurring-purchase checkouts often state cancellation windows relative to different future events: the next shipment, delivery, arrival, or order-confirmation date. The window can use calendar days or business days, can move when it lands on a holiday, and may be usable only through a phone line with limited hours. A consumer at the final confirmation screen cannot reliably turn those fragments into the last moment they can actually act.

EXIT RECEIPT intervenes immediately before payment. It converts visible Japanese terms into an auditable action trace:

`original clause → normalized rule → reference date → date arithmetic → reachable cutoff → proof to keep`

The outcome is not a recommendation to abandon the purchase. It is a safety guard the user can create while continuing: one exact last-safe-action timestamp when the screenshot supports it, or a precise statement of the input that prevents calculation.

## Scope

### In scope

- One Japanese pre-purchase checkout screenshot in JPEG, PNG, or WebP.
- Extraction of the cancellation clause, reference event/date, day-count rule, channel, hours, minimum receipt condition, and exact Japanese evidence.
- Deterministic Japan-time calculation for calendar-day, calendar-week, and business-day offsets.
- Separate display of the contractual deadline date and the last reachable contact time.
- Weekend and 2026 Japanese public-holiday handling when the merchant rule or channel calendar supports it.
- A trace from each source clause to action, deadline, and proof to retain.
- Existing minimum-commitment calculation as secondary context.
- A fixed pre-purchase sample that resolves to a concrete JST timestamp without an API key.
- Secondary receipt conveniences such as an `.ics` reminder; these are outputs of the engine, not the uniqueness claim.

### Non-goals

- Blocking checkout, making a purchase decision, or executing a purchase/cancellation.
- Legal advice, contract enforceability, or assertions that a merchant's term is lawful.
- Inventing store hours, holidays, dates, or roll rules not visible in the screenshot.
- PDF, multiple-image, account, history, email, shopping-site, or browser-extension integration.
- Treating national holidays as proof of a merchant's closure unless the extracted rule says so.
- Neo4j or another graph database for the MVP; the trace is represented as typed data.

## User scenarios

### US1 — Get the last reachable cancellation moment before paying (P1)

A consumer scans a final confirmation screen before pressing the purchase button and receives a concrete safety deadline.

**Independent verification**: the built-in sample uses a next shipment date of `2026-09-29`, a 10-calendar-day notice rule, and a weekday phone line closing at 17:00. It shows contractual date `2026-09-19` and last reachable contact time `2026-09-18 17:00 JST` because the contractual date is Saturday.

1. **Given** a known reference date and calendar-day offset, **When** the rule is calculated, **Then** the engine subtracts exact calendar days without asking the model to do arithmetic.
2. **Given** the resulting contractual date falls while a required phone channel is closed, **When** channel hours are known, **Then** the UI separately shows the latest earlier reachable closing time and labels why it moved.
3. **Given** the user views the result, **Then** the primary action says `Create exit receipt & continue`, not a purchase-blocking warning.

### US2 — Explain the calculation from Japanese source to action (P1)

The user can verify why the deadline exists and what must be done.

**Independent verification**: the sample trace presents the original Japanese clause, normalized 10-calendar-day rule, next-shipment date, weekend/channel adjustment, required phone action, and proof checklist in order.

1. **Given** any computed value, **When** it is displayed, **Then** every extracted premise links to a non-empty Japanese evidence item.
2. **Given** a cancellation channel, **When** the trace is shown, **Then** it identifies the action and evidence to retain, such as call history plus a confirmation email or screenshot.
3. **Given** a national holiday is used in arithmetic, **Then** the trace identifies the holiday-calendar source and does not imply that every merchant closes on that day.

### US3 — Refuse false precision (P1)

The user receives an actionable missing-input state instead of an invented date.

**Independent verification**: fixtures with `発送準備に入るとキャンセルできません`, a missing next-shipment date, or an undefined `営業日` calendar produce no exact timestamp.

1. **Given** no concrete reference date, **When** extraction succeeds, **Then** the result names the missing reference date and exposes no timestamp.
2. **Given** a business-day offset but no usable merchant business calendar, **When** calculated, **Then** the result is `needs_input` rather than assuming Monday–Friday.
3. **Given** only a dynamic state such as “before shipment preparation,” **When** calculated, **Then** the result is `not_computable` and explains that the trigger is not a calendar deadline.
4. **Given** a date rule but no cutoff time or channel close, **Then** the result is date-only and does not invent `23:59`.

### US4 — Cover real Japanese clause diversity (P2)

**Independent verification**: at least eight fixtures derived from current merchant policies cover next-delivery, next-shipment, arrival, order-confirmation, calendar-day, business-day, explicit previous-business-day, limited phone hours, minimum-receipt, and dynamic-state clauses.

### US5 — Work as a two-minute live demo (P2)

**Independent verification**: the fixed sample appears within one second; the exact deadline, calculation strip, and main barrier fit without scrolling at 1366×768; 390×844 has no horizontal overflow.

### US6 — Verify every automated handoff (P1)

A judge or consumer can see which system read, matched, verified, calculated, and traced the clause instead of being shown a decorative “multi-agent” animation.

**Independent verification**: a live upload emits `OPENAI READ → QDRANT MATCH → SHISA VERIFY → JST CALCULATE → NEO4J TRACE` in order, with one concrete output and live/fallback provenance for every stage.

1. **Given** a source-backed Japanese clause, **When** OpenAI extraction completes, **Then** Qdrant returns comparable current clause patterns without overwriting the screenshot.
2. **Given** extracted facts and retrieved patterns, **When** Shisa finds a conflict, **Then** the conflicting premise is removed before deterministic calculation rather than replaced with a new value.
3. **Given** a completed calculation, **When** Neo4j is available, **Then** the trace is written, read for visualization, and immediately deleted.
4. **Given** Qdrant, Shisa, or Neo4j is unavailable, **When** analysis continues, **Then** the UI identifies the local fallback and never claims the Sponsor call succeeded.

## Edge cases and failure behavior

- A contractual deadline and operational reachable deadline are never silently collapsed into one value.
- A phone line being closed on the contractual date can produce a conservative reachable cutoff, but the trace must label it as an operational safety calculation rather than a rewritten contract term.
- Explicit `前営業日` rolls the contractual date only when a usable merchant calendar exists.
- `営業日前` subtraction requires a usable merchant calendar; the national holiday list alone is insufficient to define merchant business days.
- `前日まで` means one calendar day before the reference date; without a visible time it remains date-only.
- `約7日前`, `5〜10日前`, and `発送準備に入る前` are not exact and must not produce an exact timestamp.
- A minimum receipt count can postpone the earliest cancellable shipment even when a date rule is otherwise complete.
- If the only channel is continuously available but no explicit end-of-day rule is shown, the product still displays a date rather than inferring 23:59.
- Schema-invalid model output hides all extracted facts and offers retry.

## Requirements

- **FR-001**: Accept exactly one JPEG, PNG, or WebP image no larger than 3 MB.
- **FR-002**: Classify the document before presenting live results and support only pre-purchase checkout analysis.
- **FR-003**: Use `gpt-5.4-mini`, the Responses API, image input, Structured Outputs, and `store:false` for extraction only.
- **FR-004**: Extract a normalized deadline rule without performing date or money arithmetic in the model.
- **FR-005**: Require evidence IDs for the reference event/date, offset rule, channel, hours, and minimum receipt condition when those values are present.
- **FR-006**: Calculate dates in deterministic server code using `Asia/Tokyo` semantics and an injected business calendar.
- **FR-007**: Distinguish `exact`, `date_only`, `needs_input`, and `not_computable` outcomes.
- **FR-008**: Display contractual deadline and last reachable contact time as separate fields whenever they differ.
- **FR-009**: Never assume a merchant's working days, holiday closures, cutoff time, or roll convention.
- **FR-010**: Preserve a human-readable calculation trace and a `clause → action → deadline → proof` mapping.
- **FR-011**: Keep minimum commitment and price multiplier as secondary calculated context only when complete.
- **FR-012**: Provide a fixed sample resolving `2026-09-29 − 10 calendar days = 2026-09-19`, with a weekday-phone reachable cutoff of `2026-09-18 17:00 JST`.
- **FR-013**: Generate an in-memory `.ics` reminder only from an exact reachable timestamp; do not store it.
- **FR-014**: Do not persist images or results in database, browser storage, or OpenAI response storage.
- **FR-015**: Announce progress with `aria-live`, respect reduced motion, support keyboard use, and pair warning color with text/icon.
- **FR-016**: Keep the primary timestamp and calculation explanation above the fold at 1366×768 and avoid horizontal overflow at 390×844.
- **FR-017**: Stream real stage transitions in the fixed order `OPENAI READ → QDRANT MATCH → SHISA VERIFY → JST CALCULATE → NEO4J TRACE`; do not advance with a timer.
- **FR-018**: Generate OpenAI `text-embedding-3-small` vectors and use Qdrant hybrid retrieval to return up to three source-attributed Japanese clause patterns.
- **FR-019**: Use Shisa to verify Japanese meaning and generate English explanation, while preventing it from inventing or calculating prices, dates, counts, and deadlines.
- **FR-020**: Treat deterministic JST code as the only deadline and money arithmetic authority after verification.
- **FR-021**: Produce a trace graph connecting source evidence, rule, reference event, deadline, action, proof, and retrieved patterns.
- **FR-022**: When configured, write the trace to Neo4j, read it back, and delete all nodes for the analysis in a `finally` cleanup path.
- **FR-023**: Continue with explicit local fallbacks for Qdrant, Shisa, and Neo4j failures; OpenAI extraction failure remains a hard failure.
- **FR-024**: Expose provider readiness without exposing credentials and label every stage as `live`, `fallback`, or `demo`.
- **FR-025**: Explain that the image is processed by OpenAI, extracted clauses may be processed by Qdrant and Shisa, and the transient Neo4j trace is deleted after the response.

## Key entities

- **Deadline extraction**: model-produced source facts, dates, and normalized rule components before arithmetic.
- **Deadline rule**: reference event, offset value/unit, optional explicit roll convention, and evidence.
- **Channel calendar**: contact method, working weekdays, opening/closing time, and public-holiday closure rule explicitly supported by evidence.
- **Deadline calculation**: status, contractual date, optional reachable timestamp, adjustments, missing inputs, and ordered calculation steps.
- **Action trace**: original clause, required action, deadline output, and proof the consumer should retain.
- **Checkout analysis**: validated extraction enriched with deterministic deadline and secondary monetary calculations.

## Success criteria

- **SC-001**: The sample produces `SEP 18 · 17:00 JST` within one second.
- **SC-002**: All exact/date-only fixture outputs match hand-checked expected dates.
- **SC-003**: All deliberately ambiguous fixtures expose no fabricated timestamp.
- **SC-004**: 100% of premises used by a computed fixture resolve to Japanese evidence.
- **SC-005**: The demo visually reveals the AI workflow: read clause, normalize rule, calculate calendar, prepare action/proof.
- **SC-006**: Type check, lint, unit tests, production build, desktop QA, and mobile QA pass.
- **SC-007**: A real upload produces five source-backed stage outputs; the fixed sample produces the same visual workflow labeled `DEMO DATA` within one second.
- **SC-008**: A post-run Neo4j query finds zero nodes bearing the completed analysis ID.

## Assumptions and dependencies

- Vercel hosts a stateless Next.js App Router deployment; an OpenAI key is optional for sample-only operation.
- The 2026 national-holiday set is sourced from the Cabinet Office and used only when the extracted merchant calendar says holidays matter.
- The sample is a labeled synthetic composite of verified clause patterns, not a claim about a named real merchant.
- `.ics`, scripts, and checklists are supporting artifacts and are never presented as the product's unique technology.
