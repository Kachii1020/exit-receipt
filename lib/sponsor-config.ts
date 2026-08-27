export const REQUIRED_SPONSOR_ENV = [
  "OPENAI_API_KEY",
  "QDRANT_URL",
  "QDRANT_API_KEY",
  "SHISA_API_KEY",
  "NEO4J_URI",
  "NEO4J_USERNAME",
  "NEO4J_PASSWORD",
] as const;

export type SponsorConfig = {
  openAiApiKey: string;
  qdrant: {
    url: string | null;
    apiKey: string | null;
    collection: string;
  };
  shisa: {
    apiKey: string | null;
    model: string;
  };
  neo4j: {
    uri: string | null;
    username: string | null;
    password: string | null;
    database: string | null;
  };
};

function value(name: string): string | null {
  const candidate = process.env[name]?.trim();
  return candidate ? candidate : null;
}

export function getSponsorConfig(): SponsorConfig {
  const openAiApiKey = value("OPENAI_API_KEY");
  if (!openAiApiKey) throw new Error("missing_openai_api_key");

  return {
    openAiApiKey,
    qdrant: {
      url: value("QDRANT_URL"),
      apiKey: value("QDRANT_API_KEY"),
      collection: value("QDRANT_COLLECTION") || "exit_clause_patterns_v1",
    },
    shisa: {
      apiKey: value("SHISA_API_KEY"),
      model: value("SHISA_MODEL") || "shisa-ai/shisa-v2.1-llama3.3-70b",
    },
    neo4j: {
      uri: value("NEO4J_URI"),
      username: value("NEO4J_USERNAME"),
      password: value("NEO4J_PASSWORD"),
      database: value("NEO4J_DATABASE"),
    },
  };
}

export function sponsorReadiness() {
  const configured = Object.fromEntries(
    REQUIRED_SPONSOR_ENV.map((name) => [name, Boolean(value(name))]),
  ) as Record<(typeof REQUIRED_SPONSOR_ENV)[number], boolean>;

  return {
    openai: configured.OPENAI_API_KEY,
    qdrant: configured.QDRANT_URL && configured.QDRANT_API_KEY,
    shisa: configured.SHISA_API_KEY,
    neo4j:
      configured.NEO4J_URI &&
      configured.NEO4J_USERNAME &&
      configured.NEO4J_PASSWORD,
    missing: REQUIRED_SPONSOR_ENV.filter((name) => !configured[name]),
  };
}
