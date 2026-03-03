import { z } from "zod";
import { createTool } from "./types";
import { listingRecordSchema, rawListingCardSchema } from "../../db/schema";
import { newId } from "../../utils/hash";
import { canonicalizeUrl } from "../../utils/zillow";

const inputSchema = z.object({
  runId: z.string().uuid(),
  rawCards: z.array(rawListingCardSchema),
  propertyType: z.enum(["house", "condo", "townhome", "multi_family"]).optional()
});

const outputSchema = z.object({
  parsed: z.array(listingRecordSchema),
  invalidCount: z.number().int().nonnegative(),
  parseErrors: z.array(z.string())
});

export const parseListingsTool = createTool({
  id: "parse-zillow-listings",
  description: "Parse raw listing cards into typed structured listing records",
  inputSchema,
  outputSchema,
  async execute({ runId, rawCards, propertyType }) {
    const parsed = [] as z.infer<typeof listingRecordSchema>[];
    const parseErrors: string[] = [];

    for (const card of rawCards) {
      try {
        const price = parseNumber(card.priceText);
        if (price === undefined) {
          parseErrors.push(`missing price for ${card.url}`);
          continue;
        }

        const address = card.address?.trim() || card.title?.trim();
        if (!address) {
          parseErrors.push(`missing address for ${card.url}`);
          continue;
        }

        const { city, state, zip } = parseCityStateZip(address);

        parsed.push({
          id: newId(),
          runId,
          canonicalUrl: canonicalizeUrl(card.url),
          address,
          city,
          state,
          zip,
          price,
          beds: parseNumber(card.bedsText),
          baths: parseNumber(card.bathsText),
          sqft: parseNumber(card.sqftText),
          propertyType,
          zestimate: parseNumber(card.zestimateText),
          daysOnMarket: parseInteger(card.daysOnMarketText),
          sourceData: card.raw
        });
      } catch (error) {
        parseErrors.push(
          `${card.url}: ${error instanceof Error ? error.message : "parse failure"}`
        );
      }
    }

    return {
      parsed,
      invalidCount: rawCards.length - parsed.length,
      parseErrors
    };
  }
});

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = value.replace(/,/g, "").match(/\d+(\.\d+)?/);
  if (!match) return undefined;
  return Number(match[0]);
}

function parseInteger(value: string | undefined): number | undefined {
  const parsed = parseNumber(value);
  if (parsed === undefined) return undefined;
  return Math.round(parsed);
}

function parseCityStateZip(address: string): {
  city?: string;
  state?: string;
  zip?: string;
} {
  const match = address.match(/,\s*([^,]+),\s*([A-Z]{2})\s*(\d{5})?/i);
  if (!match) return {};
  return {
    city: match[1]?.trim(),
    state: match[2]?.toUpperCase(),
    zip: match[3]
  };
}
