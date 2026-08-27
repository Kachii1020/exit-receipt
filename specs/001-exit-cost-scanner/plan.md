# Implementation Plan: EXIT RECEIPT Deadline Engine

**Spec**: [spec.md](./spec.md)  
**Research**: [research.md](./research.md)  
**Contract**: [contracts/deadline-engine.md](./contracts/deadline-engine.md)

## Summary

Evolve the existing EXIT COST checkout scanner in place. Keep image upload, classification, evidence, and secondary price calculations, but replace the report's primary value with a deterministic cancellation-deadline engine. The model extracts typed facts only. Pure code computes contractual dates, channel reachability, holiday/business-day adjustments, and the action trace.

The second evolution makes that reasoning visibly auditable through five real stages: OpenAI image extraction and embeddings, Qdrant hybrid clause retrieval, Shisa Japanese verification, the existing JST engine, and a transient Neo4j trace. Optional Sponsor failures preserve the useful result through labeled local fallbacks; OpenAI extraction remains required.

## Technical context

- Runtime/framework: Next.js 16 App Router, React 19, TypeScript 6, Node runtime.
- Existing modules: `lib/analysis.ts`, `lib/openai-analysis.ts`, `lib/sample-data.ts`, `components/exit-cost-app.tsx`.
- New foundation: `lib/deadline.ts` plus merchant-clause fixtures in `lib/deadline.test.ts`.
- Storage/integrations: OpenAI Responses API with `store:false`; Qdrant clause corpus; Shisa OpenAI-compatible API; transient Neo4j graph deleted after read; Vercel hosting.
- Verification: Vitest, TypeScript, ESLint, Next production build, Playwright visual checks.

## Existing-system findings

- The current app already enforces one image, evidence-linked facts, deterministic monetary totals, sample-only mode, and responsive result states.
- Its primary result is total cost; cancellation is unstructured text and cannot produce a date.
- Its sample lacks a next-shipment date, roll rule, and typed contact schedule.
- The current analysis schema can be extended without database or migration work because data is in memory only.
- Merchant research shows at least five distinct date semantics and several clauses that should not be calculated.

## Design

### Sponsor pipeline

- `POST /api/analyze` returns newline-delimited JSON and emits actual stage events rather than a timer.
- OpenAI returns schema-validated extraction facts. A second OpenAI call creates a `text-embedding-3-small` vector for the exact deadline clause.
- Qdrant fuses dense and deterministic Japanese bigram sparse retrieval with RRF. Matches are supporting comparisons only.
- Shisa receives the original clause, extracted facts, and top matches. Validated conflicts can null an extracted premise; Shisa cannot add a new premise.
- The existing finalizer runs after verification and remains the sole arithmetic authority.
- A typed trace is written to Neo4j, read for UI serialization, and deleted in `finally`. The same graph is produced locally if Neo4j is unavailable.
- `GET /api/health` returns only configured/missing provider flags.

### Public result additions

- `workflow`: five provider runs with status, mode, summary, and duration.
- `patternMatches`: up to three source-linked Japanese clause matches.
- `shisaVerification`: verdict, verified English meaning, field checks, and ambiguities.
- `graphTrace`: serialized nodes and edges used by the interactive trace UI.
- Stream messages are `stage`, `result`, or `error` records and are parsed incrementally by the client.

### Failure policy

- OpenAI extraction or schema validation failure: stop and expose no partial deadline or price.
- Qdrant failure: deterministic local corpus matching with `fallback` provenance.
- Shisa failure or token-integrity failure: retain source-backed OpenAI extraction with `fallback` provenance.
- Neo4j failure: render the in-memory graph with `fallback` provenance.
- Provider errors never leak credentials or raw provider response bodies to the browser.

### Components and responsibilities

- `lib/deadline.ts`: parse-safe ISO date utilities, injected calendar rules, deadline arithmetic, reachability calculation, and trace creation.
- `lib/analysis.ts`: Zod schemas, evidence reconciliation, deadline-engine invocation, and existing cost calculation.
- `lib/openai-analysis.ts`: extraction prompt and strict JSON schema for rule components; no arithmetic.
- `lib/sample-data.ts`: synthetic verified composite with an exact date and channel schedule.
- `ExitCostApp`: pre-payment framing, workflow progress, deadline-first report, calculation strip, clause/action/deadline/proof trace, secondary cost and `.ics` output.

### Data/state flow

1. User selects the screenshot at the final confirmation step.
2. The model classifies it and extracts source-backed rule primitives.
3. Zod rejects malformed output and evidence reconciliation invalidates unsupported premises.
4. The server deadline engine calculates the contractual date.
5. If a required channel is closed then, the engine computes and clearly labels the last earlier reachable closing time.
6. The UI displays exact, date-only, needs-input, or not-computable output.
7. Only exact output enables an in-memory calendar reminder.

### Error and recovery behavior

- Invalid model output returns the existing generic retryable API failure.
- Missing reference date, business calendar, or cutoff time is a valid partial analysis, not a technical failure.
- Unsupported and post-purchase documents keep dedicated states.
- Date arithmetic rejects invalid ISO dates and impossible offsets rather than rolling JavaScript dates implicitly.

## Requirement mapping

| Requirement | Design element | Verification |
| --- | --- | --- |
| FR-001–FR-003 | Existing upload route plus revised Responses schema | upload tests, code inspection |
| FR-004–FR-010 | `lib/deadline.ts`, extraction types, action trace | eight merchant-pattern fixtures |
| FR-011 | existing monetary finalizer retained as secondary | existing tests |
| FR-012 | revised fixed sample | exact-value test, browser check |
| FR-013 | client-side `.ics` from exact timestamp only | unit/helper and browser check |
| FR-014 | no persistence and `store:false` | code inspection |
| FR-015–FR-016 | revised workflow and responsive result UI | accessibility and viewport QA |

## Data and compatibility

There is no persistent schema or migration. The public API result changes by adding typed `deadlineRule`, `channel`, `referenceEvent`, `deadline`, and `actionTrace` fields while retaining current monetary fields. The sample and client are updated atomically with the route.

## Quality and operations

- Security/privacy: validate type/size; never log image contents; keep `store:false` and `Cache-Control: no-store`.
- Accuracy: inject calendar data; avoid locale-dependent date parsing; no model arithmetic.
- Accessibility: preserve focus states and live regions; make the trace readable without color.
- Performance: pure local sample; one bounded model call for live analysis.
- Rollout/rollback: validate sample deployment first; previous Vercel deployment remains a rollback target.

## Alternatives and decisions

| Decision | Choice | Reason | Rejected alternative |
| --- | --- | --- | --- |
| Unique capability | exact cancellation deadline engine | solves difficult cross-clause arithmetic | bundle of reminders/templates |
| Intervention | safety receipt immediately before payment | protects without fighting purchase intent | purchase-blocking warning |
| Calendar output | contractual date + reachable time | prevents hidden assumptions | one unexplained deadline |
| Ambiguity | explicit partial/not-computable state | preserves trust | default 23:59 or Mon–Fri |
| Trace storage | typed in-memory graph-shaped data | enough for the demo | Neo4j in two-hour MVP |
| Sponsor role | OpenAI extracts, code calculates | visible AI workflow with deterministic core | model date arithmetic |

## Governance check

| Rule/gate | Result | Evidence or exception |
| --- | --- | --- |
| Problem-solving outcome | Pass | produces an executable contact deadline |
| Uniqueness | Pass | cross-clause calendar/reachability engine is primary |
| Sponsor workflow visibility | Pass | extraction and normalization stages are visible |
| No legal advice | Pass | contractual and safety dates are labeled separately |
| False precision | Pass | four explicit calculation statuses |
| Privacy | Pass | in-memory flow and `store:false` |
