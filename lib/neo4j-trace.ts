import neo4j from "neo4j-driver";
import { graphTraceSchema, type GraphTrace } from "./sponsor-types";

export type Neo4jTraceConfig = {
  uri: string;
  username: string;
  password: string;
  database: string | null;
};

export async function persistTraceWithNeo4j(
  graph: GraphTrace,
  config: Neo4jTraceConfig,
): Promise<GraphTrace> {
  const driver = neo4j.driver(
    config.uri,
    neo4j.auth.basic(config.username, config.password),
    {
      connectionTimeout: 4_000,
      connectionAcquisitionTimeout: 4_000,
      maxTransactionRetryTime: 2_000,
    },
  );
  let readValidated = false;
  let cleanupValidated = false;
  const writeConfig = {
    routing: neo4j.routing.WRITE,
    ...(config.database ? { database: config.database } : {}),
  };
  const readConfig = {
    routing: neo4j.routing.READ,
    ...(config.database ? { database: config.database } : {}),
  };

  try {
    await driver.executeQuery(
      `
      UNWIND $nodes AS item
      CREATE (node:ExitReceiptTrace {
        analysisId: $analysisId,
        nodeId: item.id,
        type: item.type,
        label: item.label,
        detail: item.detail,
        sourceUrl: item.sourceUrl
      })
      `,
      { analysisId: graph.analysisId, nodes: graph.nodes },
      writeConfig,
    );

    await driver.executeQuery(
      `
      UNWIND $edges AS edge
      MATCH (source:ExitReceiptTrace {analysisId: $analysisId, nodeId: edge.from})
      MATCH (target:ExitReceiptTrace {analysisId: $analysisId, nodeId: edge.to})
      FOREACH (_ IN CASE WHEN edge.type = 'HAS_EVIDENCE' THEN [1] ELSE [] END |
        CREATE (source)-[:HAS_EVIDENCE {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'SUPPORTS' THEN [1] ELSE [] END |
        CREATE (source)-[:SUPPORTS {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'SIMILAR_TO' THEN [1] ELSE [] END |
        CREATE (source)-[:SIMILAR_TO {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'BASED_ON' THEN [1] ELSE [] END |
        CREATE (source)-[:BASED_ON {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'CALCULATES' THEN [1] ELSE [] END |
        CREATE (source)-[:CALCULATES {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'REQUIRES' THEN [1] ELSE [] END |
        CREATE (source)-[:REQUIRES {edgeId: edge.id}]->(target))
      FOREACH (_ IN CASE WHEN edge.type = 'PRODUCES' THEN [1] ELSE [] END |
        CREATE (source)-[:PRODUCES {edgeId: edge.id}]->(target))
      `,
      { analysisId: graph.analysisId, edges: graph.edges },
      writeConfig,
    );

    const readResult = await driver.executeQuery(
      `
      MATCH (node:ExitReceiptTrace {analysisId: $analysisId})
      OPTIONAL MATCH (node)-[relationship]->(:ExitReceiptTrace {analysisId: $analysisId})
      RETURN count(DISTINCT node) AS nodeCount,
             count(DISTINCT relationship) AS edgeCount
      `,
      { analysisId: graph.analysisId },
      readConfig,
    );
    const record = readResult.records[0];
    readValidated =
      Boolean(record) &&
      record.get("nodeCount").toNumber() === graph.nodes.length &&
      record.get("edgeCount").toNumber() === graph.edges.length;
    if (!readValidated) throw new Error("neo4j_trace_read_mismatch");
  } finally {
    try {
      await driver.executeQuery(
        `MATCH (node:ExitReceiptTrace {analysisId: $analysisId}) DETACH DELETE node`,
        { analysisId: graph.analysisId },
        writeConfig,
      );
      const remaining = await driver.executeQuery(
        `MATCH (node:ExitReceiptTrace {analysisId: $analysisId}) RETURN count(node) AS count`,
        { analysisId: graph.analysisId },
        readConfig,
      );
      cleanupValidated = remaining.records[0]?.get("count").toNumber() === 0;
    } finally {
      await driver.close();
    }
  }

  if (!readValidated || !cleanupValidated) {
    throw new Error("neo4j_trace_cleanup_failed");
  }

  return graphTraceSchema.parse({
    ...graph,
    source: "neo4j",
    transientDeleted: true,
  });
}
