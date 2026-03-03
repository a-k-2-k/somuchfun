import { z } from "zod";
import {
  enrichmentResultSchema,
  listingRecordSchema,
  SearchParams,
  searchParamsSchema
} from "../../db/schema";
import { createTool } from "./types";
import { getOpenAIClient } from "../../utils/openai";
import { env } from "../../config/env";
import { zillowAgentSystemPrompt } from "../agents/zillowAgent";

const inputSchema = z.object({
  runId: z.string().uuid(),
  params: searchParamsSchema,
  listings: z.array(listingRecordSchema)
});

const outputSchema = z.object({
  results: z.array(enrichmentResultSchema),
  embeddings: z.array(
    z.object({
      listingId: z.string().uuid(),
      vector: z.array(z.number())
    })
  ),
  tokenUsage: z.object({
    promptTokens: z.number().int().nonnegative(),
    completionTokens: z.number().int().nonnegative(),
    totalTokens: z.number().int().nonnegative()
  })
});

const llmArraySchema = z.array(
  z.object({
    listingId: z.string().uuid(),
    valueScore: z.number().min(0).max(100),
    neighborhoodNotes: z.string(),
    redFlags: z.array(z.string()),
    confidence: z.number().min(0).max(1),
    evidence: z.array(z.string())
  })
);

export const enrichListingsTool = createTool({
  id: "enrich-listings-with-llm",
  description: "Use an LLM to score listing value, notes, and red flags with evidence",
  inputSchema,
  outputSchema,
  async execute({ params, listings }) {
    const client = getOpenAIClient();
    if (!client || listings.length === 0) {
      return fallbackEnrichment(listings);
    }

    const llmResults = await runLlmEnrichment(client, params, listings);
    const embeddings = await buildEmbeddings(client, listings);

    return {
      ...llmResults,
      embeddings
    };
  }
});

async function runLlmEnrichment(
  client: NonNullable<ReturnType<typeof getOpenAIClient>>,
  params: SearchParams,
  listings: z.infer<typeof listingRecordSchema>[]
): Promise<{
  results: z.infer<typeof enrichmentResultSchema>[];
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}> {
  const response = await client.chat.completions.create({
    model: env.OPENAI_MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: zillowAgentSystemPrompt(params) },
      {
        role: "user",
        content: JSON.stringify({
          task: "Score each listing and return an array under key `results`",
          listings: listings.map((listing) => ({
            listingId: listing.id,
            address: listing.address,
            price: listing.price,
            beds: listing.beds,
            baths: listing.baths,
            sqft: listing.sqft,
            zestimate: listing.zestimate,
            daysOnMarket: listing.daysOnMarket,
            propertyType: listing.propertyType
          }))
        })
      }
    ]
  });

  const content = response.choices[0]?.message?.content ?? "{}";
  const json = parseModelJson(content);
  const parsed = llmArraySchema.safeParse(json.results ?? []);

  const usage = {
    promptTokens: response.usage?.prompt_tokens ?? 0,
    completionTokens: response.usage?.completion_tokens ?? 0,
    totalTokens: response.usage?.total_tokens ?? 0
  };

  if (!parsed.success || parsed.data.length !== listings.length) {
    return {
      ...fallbackEnrichment(listings),
      tokenUsage: usage
    };
  }

  return {
    results: parsed.data,
    tokenUsage: usage
  };
}

function parseModelJson(content: string): { results?: unknown } {
  try {
    return JSON.parse(content) as { results?: unknown };
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]) as { results?: unknown };
    } catch {
      return {};
    }
  }
}

async function buildEmbeddings(
  client: NonNullable<ReturnType<typeof getOpenAIClient>>,
  listings: z.infer<typeof listingRecordSchema>[]
): Promise<Array<{ listingId: string; vector: number[] }>> {
  const inputs = listings.map((listing) => listingToEmbeddingText(listing));
  const response = await client.embeddings.create({
    model: env.OPENAI_EMBED_MODEL,
    input: inputs
  });

  return response.data.map((item, index) => ({
    listingId: listings[index].id,
    vector: item.embedding
  }));
}

function fallbackEnrichment(listings: z.infer<typeof listingRecordSchema>[]): {
  results: z.infer<typeof enrichmentResultSchema>[];
  embeddings: Array<{ listingId: string; vector: number[] }>;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
} {
  return {
    results: listings.map((listing) => {
      const pricePerSqft = listing.sqft ? listing.price / listing.sqft : listing.price / 1200;
      const baseline = 500;
      const score = Math.max(20, Math.min(95, 80 - (pricePerSqft - baseline) / 12));
      const redFlags: string[] = [];
      if (!listing.sqft) redFlags.push("Missing sqft data");
      if ((listing.daysOnMarket ?? 0) > 45) redFlags.push("Long time on market");
      if (listing.zestimate && listing.price > listing.zestimate * 1.1) {
        redFlags.push("List price materially above Zestimate");
      }

      return {
        listingId: listing.id,
        valueScore: Math.round(score),
        neighborhoodNotes: "Heuristic fallback analysis (LLM unavailable).",
        redFlags,
        confidence: 0.45,
        evidence: [
          `price=${listing.price}`,
          `sqft=${listing.sqft ?? "unknown"}`,
          `daysOnMarket=${listing.daysOnMarket ?? "unknown"}`,
          `zestimate=${listing.zestimate ?? "unknown"}`
        ]
      };
    }),
    embeddings: [],
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  };
}

function listingToEmbeddingText(listing: z.infer<typeof listingRecordSchema>): string {
  return [
    listing.address,
    `price ${listing.price}`,
    `beds ${listing.beds ?? "unknown"}`,
    `baths ${listing.baths ?? "unknown"}`,
    `sqft ${listing.sqft ?? "unknown"}`,
    `zestimate ${listing.zestimate ?? "unknown"}`,
    `days_on_market ${listing.daysOnMarket ?? "unknown"}`,
    `property_type ${listing.propertyType ?? "unknown"}`
  ].join(" | ");
}
