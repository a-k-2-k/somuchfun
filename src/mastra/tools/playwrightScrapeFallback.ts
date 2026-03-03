import { chromium } from "playwright";
import { z } from "zod";
import { createTool } from "./types";
import {
  rawListingCardSchema,
  SearchParams,
  searchParamsSchema
} from "../../db/schema";
import { buildZillowSearchUrl, canonicalizeUrl } from "../../utils/zillow";

const inputSchema = z.object({
  params: searchParamsSchema,
  limit: z.number().int().min(1).max(250)
});

const outputSchema = z.object({
  source: z.literal("playwright"),
  cards: z.array(rawListingCardSchema),
  visitedUrls: z.array(z.string().url()),
  errors: z.array(z.string())
});

export const playwrightScrapeFallbackTool = createTool({
  id: "playwright-zillow-scrape-fallback",
  description: "Fallback browser scrape for Zillow listing cards when API crawl coverage is low",
  inputSchema,
  outputSchema,
  async execute({ params, limit }) {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const searchUrl = buildZillowSearchUrl(params);

    try {
      await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(2000);

      const cards = await page.evaluate((maxCount) => {
        const cardElements = Array.from(document.querySelectorAll("article, li")).slice(0, maxCount * 3);
        const parsed = [] as Array<Record<string, unknown>>;

        for (const el of cardElements) {
          const anchor = el.querySelector("a[href*='/homedetails/']") as HTMLAnchorElement | null;
          if (!anchor?.href) continue;

          const text = el.textContent ?? "";
          const priceMatch = text.match(/\$[\d,]+/);
          const bedMatch = text.match(/(\d+(\.\d+)?)\s*bd/i);
          const bathMatch = text.match(/(\d+(\.\d+)?)\s*ba/i);
          const sqftMatch = text.match(/([\d,]+)\s*sqft/i);

          parsed.push({
            url: anchor.href,
            title: (el.querySelector("h3, h4")?.textContent ?? "").trim() || undefined,
            address: (el.querySelector("address")?.textContent ?? "").trim() || undefined,
            priceText: priceMatch?.[0],
            bedsText: bedMatch?.[0],
            bathsText: bathMatch?.[0],
            sqftText: sqftMatch?.[0],
            raw: {
              textSample: text.slice(0, 300)
            }
          });

          if (parsed.length >= maxCount) break;
        }

        return parsed;
      }, limit);

      const normalized = cards
        .map((card) => ({
          ...card,
          url: canonicalizeUrl(String(card.url))
        }))
        .filter((card, index, arr) => arr.findIndex((item) => item.url === card.url) === index);

      return {
        source: "playwright" as const,
        cards: normalized,
        visitedUrls: [searchUrl],
        errors: []
      };
    } catch (error) {
      return {
        source: "playwright" as const,
        cards: [],
        visitedUrls: [searchUrl],
        errors: [error instanceof Error ? error.message : "unknown playwright scrape error"]
      };
    } finally {
      await page.close();
      await browser.close();
    }
  }
});
