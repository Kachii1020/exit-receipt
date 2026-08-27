import OpenAI from "openai";
import { QdrantClient } from "@qdrant/js-client-rest";
import neo4j from "neo4j-driver";

const results = {};
const collection = process.env.QDRANT_COLLECTION || "exit_clause_patterns_v1";

try {
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: "次回発送予定日の10日前まで",
  });
  results.openai = "live";
} catch (error) {
  results.openai = error?.code === "credit_balance_exhausted"
    ? "blocked_no_credits"
    : "failed";
}

try {
  const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
    checkCompatibility: false,
  });
  const count = await qdrant.count(collection, { exact: true });
  results.qdrant = count.count >= 10 ? `live_${count.count}_clauses` : "failed";
} catch {
  results.qdrant = "failed";
}

try {
  const shisa = new OpenAI({
    apiKey: process.env.SHISA_API_KEY,
    baseURL: "https://api.shisa.ai/openai/v1",
  });
  const response = await shisa.chat.completions.create({
    model: process.env.SHISA_MODEL || "shisa-ai/shisa-v2.1-llama3.3-70b",
    max_tokens: 8,
    temperature: 0,
    messages: [{ role: "user", content: "Reply with only OK." }],
  });
  results.shisa = response.choices[0]?.message.content ? "live" : "failed";
} catch {
  results.shisa = "failed";
}

const smokeId = `smoke-${Date.now()}`;
let driver;
try {
  driver = neo4j.driver(
    process.env.NEO4J_URI,
    neo4j.auth.basic(process.env.NEO4J_USERNAME, process.env.NEO4J_PASSWORD),
    { connectionTimeout: 5_000, connectionAcquisitionTimeout: 5_000 },
  );
  const databaseConfig = process.env.NEO4J_DATABASE
    ? { database: process.env.NEO4J_DATABASE }
    : {};
  await driver.executeQuery(
    "CREATE (:ExitReceiptSmoke {smokeId: $smokeId})",
    { smokeId },
    { ...databaseConfig, routing: neo4j.routing.WRITE },
  );
  const read = await driver.executeQuery(
    "MATCH (node:ExitReceiptSmoke {smokeId: $smokeId}) RETURN count(node) AS count",
    { smokeId },
    { ...databaseConfig, routing: neo4j.routing.READ },
  );
  await driver.executeQuery(
    "MATCH (node:ExitReceiptSmoke {smokeId: $smokeId}) DETACH DELETE node",
    { smokeId },
    { ...databaseConfig, routing: neo4j.routing.WRITE },
  );
  const after = await driver.executeQuery(
    "MATCH (node:ExitReceiptSmoke {smokeId: $smokeId}) RETURN count(node) AS count",
    { smokeId },
    { ...databaseConfig, routing: neo4j.routing.READ },
  );
  results.neo4j =
    read.records[0]?.get("count").toNumber() === 1 &&
    after.records[0]?.get("count").toNumber() === 0
      ? "live_cleanup_verified"
      : "failed";
} catch (error) {
  results.neo4j = `failed_${error?.code || error?.name || "unknown"}`;
  results.neo4jDetail = String(error?.message || "connection failed")
    .replaceAll(process.env.NEO4J_URI || "__never__", "[URI]")
    .split("\n")[0]
    .slice(0, 180);
} finally {
  await driver?.close();
}

process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
if ([results.qdrant, results.shisa, results.neo4j].some((value) => String(value).startsWith("failed"))) {
  process.exitCode = 1;
}
