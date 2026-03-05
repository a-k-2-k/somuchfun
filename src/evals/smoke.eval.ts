import { createRun, getReport } from "../db/repositories";
import { runZillowWorkflow } from "../mastra/workflows/zillowWorkflow";
import { newId } from "../utils/hash";
import { logger } from "../utils/logger";

async function main(): Promise<void> {
  const runId = await createRun(
    {
      location: "San Francisco CA",
      minPrice: 500000,
      maxPrice: 2500000,
      beds: 2,
      baths: 1,
      limit: 20,
      seedRawListings: [
        {
          url: "https://www.zillow.com/homedetails/123-market-st-san-francisco-ca-94105/seed1_zpid/",
          address: "123 Market St, San Francisco, CA 94105",
          priceText: "$1,150,000",
          bedsText: "2 bd",
          bathsText: "2 ba",
          sqftText: "1,050 sqft",
          zestimateText: "$1,180,000",
          daysOnMarketText: "12 days"
        },
        {
          url: "https://www.zillow.com/homedetails/450-howard-st-san-francisco-ca-94105/seed2_zpid/",
          address: "450 Howard St, San Francisco, CA 94105",
          priceText: "$980,000",
          bedsText: "2 bd",
          bathsText: "1 ba",
          sqftText: "920 sqft",
          zestimateText: "$995,000",
          daysOnMarketText: "8 days"
        },
        {
          url: "https://www.zillow.com/homedetails/800-folsom-st-san-francisco-ca-94107/seed3_zpid/",
          address: "800 Folsom St, San Francisco, CA 94107",
          priceText: "$1,420,000",
          bedsText: "3 bd",
          bathsText: "2 ba",
          sqftText: "1,360 sqft",
          zestimateText: "$1,390,000",
          daysOnMarketText: "20 days"
        }
      ]
    },
    newId()
  );

  await runZillowWorkflow(runId);
  const report = await getReport(runId);

  const passed = Boolean(
    report &&
      report.summaryMarkdown.length > 0 &&
      report.topPicks &&
      report.topPicks.length > 0
  );

  logger.info({ runId, passed, topPicks: report?.topPicks.length ?? 0 }, "smoke eval result");

  if (!passed) {
    throw new Error("smoke eval failed: report not generated");
  }
}

main().catch((error) => {
  logger.error({ error }, "smoke eval failed");
  process.exitCode = 1;
});
