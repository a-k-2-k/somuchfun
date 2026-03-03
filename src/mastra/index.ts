import { runZillowWorkflow } from "./workflows/zillowWorkflow";
import { firecrawlScrapeTool } from "./tools/firecrawlScrape";
import { playwrightScrapeFallbackTool } from "./tools/playwrightScrapeFallback";
import { parseListingsTool } from "./tools/parseListings";
import { enrichListingsTool } from "./tools/enrichListings";
import { rankListingsTool } from "./tools/rankListings";

export const mastra = {
  name: "zillow-agent-mastra",
  tools: {
    firecrawlScrapeTool,
    playwrightScrapeFallbackTool,
    parseListingsTool,
    enrichListingsTool,
    rankListingsTool
  },
  workflows: {
    runZillowWorkflow
  }
};

export default mastra;
