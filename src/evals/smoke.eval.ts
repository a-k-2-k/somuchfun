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
      limit: 20
    },
    newId()
  );

  await runZillowWorkflow(runId);
  const report = await getReport(runId);

  const passed = Boolean(report && report.summaryMarkdown.length > 0 && report.topPicks);

  logger.info({ runId, passed, topPicks: report?.topPicks.length ?? 0 }, "smoke eval result");

  if (!passed) {
    throw new Error("smoke eval failed: report not generated");
  }
}

main().catch((error) => {
  logger.error({ error }, "smoke eval failed");
  process.exitCode = 1;
});
