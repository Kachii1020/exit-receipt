import OpenAI from "openai";
import { QdrantClient } from "@qdrant/js-client-rest";
import { z } from "zod";
import clauseCorpusJson from "../data/japanese-clauses.json";
import { patternMatchSchema, type PatternMatch } from "./sponsor-types";

const clauseRecordSchema = z
  .object({
    id: z.string().min(1),
    merchant: z.string().min(1),
    sourceUrl: z.string().url(),
    originalJapanese: z.string().min(1),
    normalizedRule: z.string().min(1),
    tags: z.array(z.string()),
  })
  .strict();

export const CLAUSE_CORPUS = z.array(clauseRecordSchema).parse(clauseCorpusJson);

export type SparseVector = { indices: number[]; values: number[] };

function normalizeJapanese(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s、。・「」『』（）()]/g, "");
}

function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function japaneseSparseVector(value: string): SparseVector {
  const normalized = normalizeJapanese(value);
  const counts = new Map<number, number>();
  const grams = normalized.length < 2 ? [normalized] : Array.from(
    { length: normalized.length - 1 },
    (_, index) => normalized.slice(index, index + 2),
  );

  for (const gram of grams.filter(Boolean)) {
    const id = fnv1a32(gram);
    counts.set(id, (counts.get(id) || 0) + 1);
  }

  const entries = [...counts.entries()].sort(([left], [right]) => left - right);
  const magnitude = Math.sqrt(
    entries.reduce((sum, [, count]) => sum + count * count, 0),
  ) || 1;

  return {
    indices: entries.map(([id]) => id),
    values: entries.map(([, count]) => count / magnitude),
  };
}

function localSimilarity(left: string, right: string): number {
  const leftIds = new Set(japaneseSparseVector(left).indices);
  const rightIds = new Set(japaneseSparseVector(right).indices);
  const intersection = [...leftIds].filter((id) => rightIds.has(id)).length;
  const union = new Set([...leftIds, ...rightIds]).size || 1;
  return intersection / union;
}

export function matchClausesLocally(query: string): PatternMatch[] {
  return CLAUSE_CORPUS.map((record) => ({
    id: record.id,
    merchant: record.merchant,
    sourceUrl: record.sourceUrl,
    originalJapanese: record.originalJapanese,
    normalizedRule: record.normalizedRule,
    score: Number(localSimilarity(query, record.originalJapanese).toFixed(4)),
  }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map((match) => patternMatchSchema.parse(match));
}

export type QdrantMatchConfig = {
  url: string;
  apiKey: string;
  collection: string;
  openAiApiKey: string;
};

export async function matchClausesWithQdrant(
  query: string,
  config: QdrantMatchConfig,
): Promise<{ matches: PatternMatch[]; retrievalMode: "hybrid" | "sparse" }> {
  const openai = new OpenAI({ apiKey: config.openAiApiKey });
  let dense: number[] | null = null;
  try {
    const embeddingResponse = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: query,
      encoding_format: "float",
    });
    const candidate = embeddingResponse.data[0]?.embedding;
    if (candidate?.length === 1536) dense = candidate;
  } catch {
    dense = null;
  }

  const client = new QdrantClient({
    url: config.url,
    apiKey: config.apiKey,
    timeout: 4_500,
    checkCompatibility: false,
  });
  const response = dense
    ? await client.query(config.collection, {
        prefetch: [
          { query: dense, using: "dense", limit: 8 },
          { query: japaneseSparseVector(query), using: "jp_lexical", limit: 8 },
        ],
        query: { fusion: "rrf" },
        limit: 3,
        with_payload: true,
      })
    : await client.query(config.collection, {
        query: japaneseSparseVector(query),
        using: "jp_lexical",
        limit: 3,
        with_payload: true,
      });

  const matches = response.points.map((point) => {
    const payload = point.payload || {};
    return patternMatchSchema.parse({
      id: String(payload.id || point.id),
      merchant: payload.merchant,
      sourceUrl: payload.sourceUrl,
      originalJapanese: payload.originalJapanese,
      normalizedRule: payload.normalizedRule,
      score: point.score,
    });
  });
  return { matches, retrievalMode: dense ? "hybrid" : "sparse" };
}
