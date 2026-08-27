# Contract: Sponsor Pipeline

## Ordered stages

`openai_read → qdrant_match → shisa_verify → jst_calculate → neo4j_trace`

Every stage emits `running` and one terminal status. `mode=live` means the named provider returned validated data, `fallback` means local behavior was used, and `demo` is reserved for the fixed sample.

## Stream records

- `stage`: stage, provider, status, mode, summary, and duration in milliseconds.
- `result`: one schema-validated Sponsor analysis.
- `error`: stable public code and retryable message; no raw provider body.

## Trust boundaries

- OpenAI extracts visible facts and produces the dense search embedding; it does not calculate.
- Qdrant retrieves comparisons and cannot change the checkout facts.
- Shisa can confirm or veto an existing premise, but cannot create a new numeric/date premise.
- JST code is the only calculator.
- Neo4j stores only the transient text trace, never the image, and deletes by random analysis ID after read.

## Recovery

OpenAI extraction is required. Qdrant, Shisa, and Neo4j use labeled local fallbacks that preserve the core deadline result.
