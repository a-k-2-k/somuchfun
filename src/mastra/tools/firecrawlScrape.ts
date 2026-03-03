import { z } from "zod";
import { createTool } from "./types";
import {
  SearchParams,
  rawListingCardSchema,
  searchParamsSchema
} from "../../db/schema";
import { env } from "../../config/env";
import { withRetry } from "../../utils/retry";
import { buildZillowSearchUrl } from "../../utils/zillow";
import {
  extractListingCardsFromHtml,
  extractListingUrlsFromText
} from "../../utils/zillowExtract";

const inputSchema = z.object({
  params: searchParamsSchema,
  limit: z.number().int().min(1).max(250)
});

const outputSchema = z.object({
  source: z.literal("firecrawl"),
  cards: z.array(rawListingCardSchema),
  visitedUrls: z.array(z.string().url()),
  fallbackSuggested: z.boolean(),
  errors: z.array(z.string())
});

type FirecrawlResponse = {
  success?: boolean;
  data?: {
    markdown?: string;
    html?: string;
    metadata?: Record<string, unknown>;
  };
  error?: string;
};

export const firecrawlScrapeTool = createTool({
  id: "firecrawl-zillow-scrape",
  description: "Scrape Zillow listing result pages via Firecrawl and extract listing URLs",
  inputSchema,
  outputSchema,
  async execute({ params, limit }) {
    if (!env.FIRECRAWL_API_KEY) {
      return {
        source: "firecrawl" as const,
        cards: [],
        visitedUrls: [],
        fallbackSuggested: true,
        errors: ["FIRECRAWL_API_KEY missing"]
      };
    }

    const searchUrl = buildZillowSearchUrl(params);

    const response = await withRetry(async () => {
      const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.FIRECRAWL_API_KEY}`
        },
        body: JSON.stringify({
          url: searchUrl,
          formats: ["markdown", "html"],
          maxAge: 0,
          actions: [
            { type: "wait", milliseconds: 1500 },
            { type: "scroll", direction: "down" },
            { type: "wait", milliseconds: 1500 }
          ]
        })
      });

      if (!res.ok) {
        throw new Error(`Firecrawl HTTP ${res.status}`);
      }

      return (await res.json()) as FirecrawlResponse;
    });

    const markdown = response.data?.markdown ?? "";
    const html = response.data?.html ?? "";

    const cardsFromJson = extractListingCardsFromHtml(html, "firecrawl-next-data", limit);
    const urlsFromText = [...extractListingUrlsFromText(markdown), ...extractListingUrlsFromText(html)];

    const cardsByUrl = new Map(cardsFromJson.map((card) => [card.url, card]));

    for (const url of urlsFromText) {
      if (!cardsByUrl.has(url)) {
        cardsByUrl.set(url, {
          url,
          raw: {
            source: "firecrawl-url-regex",
            searchUrl
          }
        });
      }
    }

    const cards = Array.from(cardsByUrl.values()).slice(0, limit);

    return {
      source: "firecrawl" as const,
      cards,
      visitedUrls: [searchUrl],
      fallbackSuggested: cards.length < Math.min(limit, env.SCRAPE_COMPLETENESS_MIN),
      errors: [
        ...(response.error ? [response.error] : []),
        ...(cards.length === 0 ? ["No listings extracted from Firecrawl response"] : [])
      ]
    };
  }
});
