import {
  completeRunStep,
  createRunStep,
  failRunStep,
  findComparables,
  getRun,
  markRunCompleted,
  markRunFailed,
  markRunRunning,
  markRunStep,
  saveEmbeddings,
  saveListings,
  saveReport,
  upsertVisitedUrls
} from "../../db/repositories";
import {
  MarketReport,
  RawListingCard,
  SearchParams,
  WorkflowStep,
  WorkflowState,
  searchParamsSchema,
  workflowStateSchema
} from "../../db/schema";
import { env } from "../../config/env";
import { firecrawlScrapeTool } from "../tools/firecrawlScrape";
import { playwrightScrapeFallbackTool } from "../tools/playwrightScrapeFallback";
import { parseListingsTool } from "../tools/parseListings";
import { enrichListingsTool } from "../tools/enrichListings";
import { rankListingsTool } from "../tools/rankListings";
import { logger } from "../../utils/logger";
import { sha256 } from "../../utils/hash";

export async function runZillowWorkflow(runId: string): Promise<void> {
  const run = await getRun(runId);
  if (!run) {
    throw new Error(`run ${runId} not found`);
  }

  const params = normalizeParams(run.search_params);
  const state: WorkflowState = workflowStateSchema.parse({
    runId,
    traceId: run.trace_id,
    params,
    rawListings: [],
    parsedListings: [],
    enrichment: [],
    rankedListings: []
  });

  await markRunRunning(runId);
  logger.info({ runId, traceId: run.trace_id, params }, "workflow started");

  try {
    let scrapeDiagnostics: string[] = [];

    state.params = await executeStep(state, "input", async () => {
      return normalizeParams(params);
    });

    const scrapeOutput = await executeStep(state, "scrape", async () => {
      if ((state.params.seedRawListings?.length ?? 0) > 0) {
        const cards = state.params.seedRawListings!.map((seed) => ({
          ...seed,
          raw: { source: "seed-raw-listings" }
        }));

        return {
          cards,
          diagnostics: ["Using seedRawListings from request payload (network scrape skipped)"]
        };
      }

      const firecrawl = await firecrawlScrapeTool.run({
        params: state.params,
        limit: state.params.limit ?? env.DEFAULT_LISTING_LIMIT
      });

      const cards = [...firecrawl.cards];
      const diagnostics = [...firecrawl.errors];
      const visited = firecrawl.visitedUrls.map((url) => ({
        url,
        status: "firecrawl",
        contentHash: sha256(url)
      }));

      if (firecrawl.fallbackSuggested) {
        const fallback = await playwrightScrapeFallbackTool.run({
          params: state.params,
          limit: state.params.limit ?? env.DEFAULT_LISTING_LIMIT
        });

        for (const card of fallback.cards) {
          if (!cards.find((item) => item.url === card.url)) {
            cards.push(card);
          }
        }
        diagnostics.push(...fallback.errors);

        for (const url of fallback.visitedUrls) {
          visited.push({ url, status: "playwright", contentHash: sha256(url) });
        }
      }

      await upsertVisitedUrls(runId, visited);
      return {
        cards: cards.slice(0, state.params.limit ?? env.DEFAULT_LISTING_LIMIT) as RawListingCard[],
        diagnostics
      };
    });
    state.rawListings = scrapeOutput.cards;
    scrapeDiagnostics = scrapeOutput.diagnostics;

    if (env.REQUIRE_NON_EMPTY_SCRAPE && state.rawListings.length === 0) {
      throw new Error(
        `scrape returned 0 listings${
          scrapeDiagnostics.length > 0 ? `: ${scrapeDiagnostics.join(" | ")}` : ""
        }`
      );
    }

    state.parsedListings = await executeStep(state, "parse", async () => {
      const parsed = await parseListingsTool.run({
        runId,
        rawCards: state.rawListings,
        propertyType: state.params.propertyType
      });

      await saveListings(runId, parsed.parsed);
      return parsed.parsed;
    });

    const enrichOutput = await executeStep(state, "enrich", async () => {
      return enrichListingsTool.run({
        runId,
        params: state.params,
        listings: state.parsedListings
      });
    });

    state.enrichment = enrichOutput.results;

    if (enrichOutput.embeddings.length > 0) {
      const listingById = new Map(state.parsedListings.map((listing) => [listing.id, listing]));
      await saveEmbeddings(
        runId,
        enrichOutput.embeddings.map((item) => ({
          listingId: item.listingId,
          embedding: item.vector,
          metadata: {
            location: state.params.location,
            propertyType: state.params.propertyType ?? "unknown",
            price: listingById.get(item.listingId)?.price ?? null
          }
        }))
      );
    }

    const ranked = await executeStep(state, "filter", async () => {
      const comparables = [] as Array<{
        listingId: string;
        historicalMedianPrice?: number;
        avgDistance?: number;
      }>;

      for (const item of enrichOutput.embeddings) {
        const similar = await findComparables(
          item.vector,
          state.params.location,
          state.params.propertyType,
          env.RAG_TOP_K
        );
        const prices = similar
          .map((s) => Number((s.metadata.price as number | string | undefined) ?? NaN))
          .filter((value) => Number.isFinite(value));

        comparables.push({
          listingId: item.listingId,
          historicalMedianPrice: prices.length ? median(prices) : undefined,
          avgDistance: similar.length
            ? similar.reduce((acc, row) => acc + row.distance, 0) / similar.length
            : undefined
        });
      }

      return rankListingsTool.run({
        params: state.params,
        listings: state.parsedListings,
        enrichment: state.enrichment,
        comparables
      });
    });

    state.rankedListings = ranked.ranked;

    const report = await executeStep(state, "report", async () => {
      const topPicks = state.rankedListings.slice(0, 10);
      const marketInsights = buildMarketInsights(
        state,
        state.params.location,
        scrapeDiagnostics
      );
      const summaryMarkdown = buildMarkdownSummary(topPicks, marketInsights, state.params);

      const output: MarketReport = {
        runId,
        summaryMarkdown,
        topPicks,
        marketInsights,
        generatedAt: new Date().toISOString()
      };

      await saveReport(runId, output);
      return output;
    });

    state.report = report;

    await markRunCompleted(runId);
    logger.info(
      {
        runId,
        traceId: state.traceId,
        listingsScraped: state.rawListings.length,
        listingsParsed: state.parsedListings.length,
        ranked: state.rankedListings.length
      },
      "workflow completed"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "workflow failed";
    await markRunFailed(runId, message);
    logger.error({ runId, error }, "workflow failed");
    throw error;
  }
}

async function executeStep<T>(
  state: WorkflowState,
  step: WorkflowStep,
  operation: () => Promise<T>
): Promise<T> {
  await markRunStep(state.runId, step);
  const stepRecordId = await createRunStep(state.runId, step, {
    runId: state.runId,
    step,
    traceId: state.traceId
  });

  const startedAt = Date.now();
  try {
    const output = await operation();
    await completeRunStep(stepRecordId, {
      durationMs: Date.now() - startedAt,
      output
    });
    return output;
  } catch (error) {
    await failRunStep(stepRecordId, error instanceof Error ? error.message : "step failed");
    throw error;
  }
}

function normalizeParams(params: SearchParams): SearchParams {
  const parsed = searchParamsSchema.parse(params);
  return {
    ...parsed,
    location: parsed.location.trim(),
    limit: parsed.limit ?? env.DEFAULT_LISTING_LIMIT
  };
}

function buildMarketInsights(
  state: WorkflowState,
  location: string,
  scrapeDiagnostics: string[]
): string[] {
  const prices = state.parsedListings.map((listing) => listing.price);
  const medPrice = prices.length ? median(prices) : 0;
  const avgDom =
    state.parsedListings
      .map((listing) => listing.daysOnMarket)
      .filter((value): value is number => typeof value === "number")
      .reduce((acc, value, _, arr) => acc + value / arr.length, 0) || 0;

  const avgValueIndex =
    state.rankedListings.reduce((acc, row) => acc + row.valueIndex, 0) /
    Math.max(1, state.rankedListings.length);

  const insights = [
    `${location}: median observed list price is $${Math.round(medPrice).toLocaleString()}.`,
    `Average days on market across parsed listings is ${Math.round(avgDom)} days.`,
    `Average value index for eligible listings is ${avgValueIndex.toFixed(1)}.`
  ];

  if (state.rawListings.length === 0) {
    insights.push("No listings were scraped for this run.");
  }

  if (state.rawListings.length > 0 && state.parsedListings.length === 0) {
    insights.push("Listings were scraped but none passed parser validation.");
  }

  if (scrapeDiagnostics.length > 0) {
    insights.push(`Scrape diagnostics: ${scrapeDiagnostics.slice(0, 3).join(" | ")}.`);
  }

  return insights;
}

function buildMarkdownSummary(
  topPicks: WorkflowState["rankedListings"],
  insights: string[],
  params: SearchParams
): string {
  const lines = [
    `# Zillow Value Report`,
    "",
    `Location: **${params.location}**`,
    `Filters: minPrice=${params.minPrice ?? "n/a"}, maxPrice=${params.maxPrice ?? "n/a"}, beds=${params.beds ?? "n/a"}, baths=${params.baths ?? "n/a"}, type=${params.propertyType ?? "any"}`,
    "",
    "## Market Insights",
    ...insights.map((item) => `- ${item}`),
    "",
    "## Top Picks"
  ];

  for (const [index, listing] of topPicks.entries()) {
    lines.push(
      `${index + 1}. [${listing.address}](${listing.canonicalUrl}) — value index **${listing.valueIndex.toFixed(1)}**`
    );
    lines.push(`   ${listing.summary}`);
  }

  if (topPicks.length === 0) {
    lines.push("No listings satisfied the ranking filters.");
  }

  return lines.join("\n");
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }
  return sorted[middle];
}
