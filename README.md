# EXIT RECEIPT

Turn a Japanese cancellation clause into the last moment you can actually act—before pressing the order button.

**Live demo:** <https://exit-cost.vercel.app>

`OPENAI READ → QDRANT MATCH → SHISA VERIFY → JST CALCULATE → NEO4J TRACE`

## What the MVP proves

- The fixed composite sample reads a next shipment date of `2026-09-29`, subtracts a visible 10-calendar-day notice rule, and produces the contractual date `2026-09-19`.
- Because the required weekday phone channel is closed on Saturday, it separately shows the last reachable cutoff: `2026-09-18 17:00 JST`.
- Every extracted premise links to original Japanese evidence.
- OpenAI extracts the checkout facts and creates dense search embeddings.
- Qdrant matches the clause against a source-attributed Japanese contract corpus.
- Shisa verifies Japanese nuance and produces the English explanation without adding numeric facts.
- Deterministic TypeScript performs all date and money arithmetic.
- Neo4j writes and reads the clause-to-proof graph, then deletes it immediately.
- Calendar days, calendar weeks, merchant business days, explicit previous-business-day rules, limited phone hours, and 2026 Japanese holidays have fixture coverage.
- Approximate, dynamic, or incomplete terms produce `needs_input` or `not_computable`, never a fabricated timestamp.
- The user can download an in-memory `.ics` exit receipt only when an exact reachable time exists.
- Images and results are not stored in a database or browser storage.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The fixed sample works with no credentials.

To enable arbitrary screenshot analysis, copy `.env.example` to `.env.local` and provide the Sponsor credentials:

```bash
OPENAI_API_KEY=
QDRANT_URL=
QDRANT_API_KEY=
SHISA_API_KEY=
NEO4J_URI=
NEO4J_USERNAME=
NEO4J_PASSWORD=
```

The API accepts one JPEG, PNG, or WebP image up to 3 MB. It uses the OpenAI Responses API with `gpt-5.4-mini`, Structured Outputs, and `store:false`.

Seed the Qdrant clause corpus once:

```bash
npm run seed:qdrant
```

## Demo screenshots

- [Exact weekday-phone example](artifacts/demo-checkout-01-exact.png)
- [Previous-business-day holiday example](artifacts/demo-checkout-02-holiday.png)

## Verify

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Product artifacts, real-clause research, and the calculation contracts are in `specs/001-exit-cost-scanner/`.
