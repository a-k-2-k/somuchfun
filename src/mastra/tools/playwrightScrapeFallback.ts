import { chromium } from "playwright";
import { z } from "zod";
import { createTool } from "./types";
import { rawListingCardSchema, searchParamsSchema } from "../../db/schema";
import { buildZillowSearchUrl, canonicalizeUrl } from "../../utils/zillow";
import {
  extractListingCardsFromHtml,
  extractListingUrlsFromText
} from "../../utils/zillowExtract";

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
    const page = await browser.newPage({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    });
    const searchUrl = buildZillowSearchUrl(params);

    try {
      await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(2000);

      for (let i = 0; i < 3; i += 1) {
        await page.mouse.wheel(0, 3000);
        await page.waitForTimeout(800);
      }

      const html = await page.content();
      const cardsFromJson = extractListingCardsFromHtml(html, "playwright-next-data", limit);

      const domCards = await page.evaluate((maxCount) => {
        const cardElements = Array.from(document.querySelectorAll("article, li")).slice(0, maxCount * 5);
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
              source: "playwright-dom",
              textSample: text.slice(0, 300)
            }
          });

          if (parsed.length >= maxCount) break;
        }

        return parsed;
      }, limit);

      const textUrls = extractListingUrlsFromText(html);

      const cardsByUrl = new Map(cardsFromJson.map((card) => [card.url, card]));

      for (const card of domCards) {
        const normalizedUrl = canonicalizeUrl(String(card.url));
        if (!cardsByUrl.has(normalizedUrl)) {
          cardsByUrl.set(normalizedUrl, {
            ...card,
            url: normalizedUrl
          });
        }
      }

      for (const url of textUrls) {
        if (!cardsByUrl.has(url)) {
          cardsByUrl.set(url, {
            url,
            raw: {
              source: "playwright-url-regex"
            }
          });
        }
      }

      const cards = Array.from(cardsByUrl.values()).slice(0, limit);

      return {
        source: "playwright" as const,
        cards,
        visitedUrls: [searchUrl],
        errors: cards.length === 0 ? ["No listings extracted from Playwright page"] : []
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
