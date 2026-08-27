# Tasks: EXIT RECEIPT Deadline Engine

## Dependencies

- T103 depends on T101–T102.
- T105 depends on T103–T104.
- T107 depends on T105–T106.
- T109 depends on all implementation tasks.

## Research and contract

- [x] T101 [US4] Record eight current Japanese merchant clause patterns and failure classes in `research.md`.
- [x] T102 [US1] Define deterministic extraction/calculation boundary in `contracts/deadline-engine.md`.

## US1 — Last reachable moment

- [x] T103 [US1] Add failing calendar and reachability fixtures in `lib/deadline.test.ts` — covers FR-006–FR-009 and FR-012.
- [x] T104 [US1] Implement the pure engine in `lib/deadline.ts` — passes T103 without model arithmetic.

## US2 — Auditable action trace

- [x] T105 [US2] Extend schemas and finalization in `lib/analysis.ts` — covers FR-004, FR-005, FR-010, and FR-011.
- [x] T106 [US2] Revise fixed sample and screenshot artwork in `lib/sample-data.ts` and `public/samples/checkout.svg` — covers FR-012.

## US3 — False precision and live extraction

- [x] T107 [US3] Revise strict Structured Output and extraction prompt in `lib/openai-analysis.ts` — covers FR-003–FR-005.
- [x] T108 [US3] Add partial, unsupported, and invalid-rule analysis tests — covers FR-007 and FR-009.

## US5 — Pre-payment demo

- [x] T109 [US5] Make deadline, calculation strip, and action trace primary in `components/exit-cost-app.tsx` and `app/globals.css` — covers FR-008, FR-010, FR-015, FR-016.
- [x] T110 [US5] Add exact-only in-memory `.ics` output — covers FR-013.

## Cross-cutting verification

- [x] T111 Run type check, lint, tests, and production build; reconcile artifacts.
- [x] T112 Run browser QA at 1366×768 and 390×844, including sample, keyboard, reduced motion, and no-overflow checks.
- [x] T113 Redeploy to Vercel and verify sample plus live-unavailable behavior.

## Sponsor pipeline evolution

- [x] T114 [US6] Add Sponsor result and stream contracts plus demo data — covers FR-017, FR-021, FR-024.
- [x] T115 [US6] Add the source-attributed clause corpus, Qdrant hybrid matcher, and seed command — covers FR-018.
- [x] T116 [US6] Add Shisa verification with conflict nulling and numeric-token integrity checks — covers FR-019–FR-020.
- [x] T117 [US6] Add transient Neo4j write/read/delete and local graph fallback — covers FR-021–FR-023.
- [x] T118 [US6] Convert `/api/analyze` and the client to actual NDJSON stage streaming — covers FR-017, FR-023–FR-024.
- [x] T119 [US6] Render the five-stage workflow, Qdrant matches, Shisa verdict, and interactive trace graph — covers FR-017–FR-025.
- [x] T120 Add provider and pipeline regression tests; run typecheck, lint, 32 tests, production build, live Sponsor smoke, public health check, and Vercel production deployment.
