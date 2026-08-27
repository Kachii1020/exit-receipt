import { readFile } from "node:fs/promises";
import OpenAI from "openai";
import { QdrantClient } from "@qdrant/js-client-rest";

const corpusUrl = new URL("../data/japanese-clauses.json", import.meta.url);

function normalizeJapanese(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s、。・「」『』（）()]/g, "");
}

function fnv1a32(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function sparseVector(value) {
  const normalized = normalizeJapanese(value);
  const grams = normalized.length < 2
    ? [normalized]
    : Array.from(
        { length: normalized.length - 1 },
        (_, index) => normalized.slice(index, index + 2),
      );
  const counts = new Map();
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

const required = ["OPENAI_API_KEY", "QDRANT_URL", "QDRANT_API_KEY"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(`Missing environment variables: ${missing.join(", ")}`);
}

const collection = process.env.QDRANT_COLLECTION || "exit_clause_patterns_v1";
const corpus = JSON.parse(await readFile(corpusUrl, "utf8"));
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const qdrant = new QdrantClient({
  url: process.env.QDRANT_URL,
  apiKey: process.env.QDRANT_API_KEY,
  checkCompatibility: false,
});

const exists = await qdrant.collectionExists(collection);
if (!exists.exists) {
  await qdrant.createCollection(collection, {
    vectors: { dense: { size: 1536, distance: "Cosine" } },
    sparse_vectors: {
      jp_lexical: { index: { on_disk: false }, modifier: "idf" },
    },
  });
}

let embeddings = null;
try {
  embeddings = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: corpus.map((record) => record.originalJapanese),
    encoding_format: "float",
  });
} catch (error) {
  process.stderr.write(
    `OpenAI embeddings unavailable; seeding Qdrant sparse vectors only (${error?.code || "request_failed"}).\n`,
  );
}

await qdrant.upsert(collection, {
  wait: true,
  points: corpus.map((record, index) => ({
    id: index + 1,
    vector: embeddings
      ? {
          dense: embeddings.data[index].embedding,
          jp_lexical: sparseVector(record.originalJapanese),
        }
      : { jp_lexical: sparseVector(record.originalJapanese) },
    payload: record,
  })),
});

const count = await qdrant.count(collection, { exact: true });
process.stdout.write(
  `Qdrant collection ${collection} ready with ${count.count} clauses (${embeddings ? "hybrid" : "sparse"}).\n`,
);
