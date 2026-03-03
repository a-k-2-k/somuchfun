import { z } from "zod";
import {
  enrichmentResultSchema,
  listingRecordSchema,
  listingScoreSchema,
  searchParamsSchema
} from "../../db/schema";
import { createTool } from "./types";

const comparableSchema = z.object({
  listingId: z.string().uuid(),
  historicalMedianPrice: z.number().nonnegative().optional(),
  avgDistance: z.number().nonnegative().optional()
});

const inputSchema = z.object({
  params: searchParamsSchema,
  listings: z.array(listingRecordSchema),
  enrichment: z.array(enrichmentResultSchema),
  comparables: z.array(comparableSchema).default([])
});

const outputSchema = z.object({
  ranked: z.array(listingScoreSchema),
  excludedListingIds: z.array(z.string().uuid())
});

export const rankListingsTool = createTool({
  id: "rank-listings",
  description: "Apply deterministic filtering and ranking to enriched listings",
  inputSchema,
  outputSchema,
  async execute({ params, listings, enrichment, comparables = [] }) {
    const enrichmentById = new Map(enrichment.map((item) => [item.listingId, item]));
    const comparablesById = new Map(comparables.map((item) => [item.listingId, item]));

    const excludedListingIds: string[] = [];

    const eligible = listings.filter((listing) => {
      if (params.minPrice && listing.price < params.minPrice) return false;
      if (params.maxPrice && listing.price > params.maxPrice) return false;
      if (params.beds && (listing.beds ?? 0) < params.beds) return false;
      if (params.baths && (listing.baths ?? 0) < params.baths) return false;
      if (params.propertyType && listing.propertyType !== params.propertyType) return false;
      return true;
    });

    const ranked = eligible
      .map((listing) => {
        const enrich = enrichmentById.get(listing.id);
        const comparable = comparablesById.get(listing.id);

        const modelScore = enrich?.valueScore ?? 50;
        const pricePerSqft = listing.sqft ? listing.price / listing.sqft : listing.price / 1200;
        const pricePerSqftSignal = clamp(100 - pricePerSqft / 12, 0, 100);

        let zestimateDeltaSignal = 50;
        if (listing.zestimate && listing.zestimate > 0) {
          const deltaPct = ((listing.zestimate - listing.price) / listing.zestimate) * 100;
          zestimateDeltaSignal = clamp(50 + deltaPct, 0, 100);
        }

        if (comparable?.historicalMedianPrice && comparable.historicalMedianPrice > 0) {
          const histDelta =
            ((comparable.historicalMedianPrice - listing.price) / comparable.historicalMedianPrice) * 100;
          zestimateDeltaSignal = clamp(zestimateDeltaSignal * 0.6 + (50 + histDelta) * 0.4, 0, 100);
        }

        const redFlagPenalty = (enrich?.redFlags.length ?? 0) * 7;

        const valueIndex =
          modelScore * 0.5 +
          pricePerSqftSignal * 0.2 +
          zestimateDeltaSignal * 0.3 -
          redFlagPenalty;

        return {
          listingId: listing.id,
          canonicalUrl: listing.canonicalUrl,
          address: listing.address,
          valueIndex: round2(valueIndex),
          scoreBreakdown: {
            modelScore: round2(modelScore),
            pricePerSqftSignal: round2(pricePerSqftSignal),
            zestimateDeltaSignal: round2(zestimateDeltaSignal),
            redFlagPenalty: round2(redFlagPenalty)
          },
          summary: buildSummary(listing, enrich?.redFlags ?? [])
        };
      })
      .sort((a, b) => b.valueIndex - a.valueIndex);

    for (const listing of listings) {
      if (!eligible.find((item) => item.id === listing.id)) {
        excludedListingIds.push(listing.id);
      }
    }

    return { ranked, excludedListingIds };
  }
});

function buildSummary(listing: z.infer<typeof listingRecordSchema>, redFlags: string[]): string {
  const ppsf = listing.sqft ? Math.round(listing.price / listing.sqft) : undefined;
  const redFlagText = redFlags.length ? ` Red flags: ${redFlags.join("; ")}.` : "";
  return `Listed at $${listing.price.toLocaleString()}${ppsf ? ` (~$${ppsf}/sqft)` : ""}.${redFlagText}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
