import { describe, expect, it } from "vitest";
import { parseListingsTool } from "../mastra/tools/parseListings";
import { rankListingsTool } from "../mastra/tools/rankListings";
import { newId } from "../utils/hash";

describe("parseListingsTool", () => {
  it("rejects malformed listing cards and returns typed parse errors", async () => {
    const runId = newId();
    const output = await parseListingsTool.run({
      runId,
      rawCards: [
        {
          url: "https://www.zillow.com/homedetails/example",
          address: "123 Test St, San Francisco, CA 94107"
        }
      ]
    });

    expect(output.parsed).toHaveLength(0);
    expect(output.invalidCount).toBe(1);
    expect(output.parseErrors[0]).toContain("missing price");
  });
});

describe("rankListingsTool", () => {
  it("filters out listings outside configured constraints", async () => {
    const listingId = newId();
    const output = await rankListingsTool.run({
      params: {
        location: "San Francisco",
        minPrice: 1000000,
        beds: 2,
        baths: 2,
        propertyType: "condo",
        limit: 10
      },
      listings: [
        {
          id: listingId,
          runId: newId(),
          canonicalUrl: "https://www.zillow.com/homedetails/sample",
          address: "123 Test St, San Francisco, CA 94107",
          price: 800000,
          beds: 1,
          baths: 1,
          propertyType: "condo"
        }
      ],
      enrichment: [
        {
          listingId,
          valueScore: 75,
          neighborhoodNotes: "note",
          redFlags: [],
          confidence: 0.8,
          evidence: []
        }
      ],
      comparables: []
    });

    expect(output.ranked).toHaveLength(0);
    expect(output.excludedListingIds).toContain(listingId);
  });
});
