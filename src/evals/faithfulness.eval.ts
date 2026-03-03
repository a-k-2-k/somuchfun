import { query } from "../db/client";
import { MarketReport } from "../db/schema";
import { logger } from "../utils/logger";

type ReportRow = {
  run_id: string;
  report_json: MarketReport;
};

async function main(): Promise<void> {
  const result = await query<ReportRow>(
    `SELECT run_id, report_json
     FROM reports
     ORDER BY generated_at DESC
     LIMIT 1`
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error("no reports found; run smoke eval first");
  }

  const report = row.report_json;
  const total = report.topPicks.length;

  if (total === 0) {
    throw new Error("faithfulness cannot be scored because topPicks is empty; improve scrape/parsing or provide provider keys");
  }

  const grounded = report.topPicks.filter((pick) => /\$\d|value index/i.test(pick.summary)).length;
  const score = grounded / total;

  logger.info(
    {
      runId: row.run_id,
      score,
      total,
      grounded,
      threshold: 0.8
    },
    "faithfulness eval"
  );

  if (score < 0.8) {
    throw new Error(`faithfulness below threshold: ${score}`);
  }
}

main().catch((error) => {
  logger.error(
    {
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : { message: String(error) }
    },
    "faithfulness eval failed"
  );
  process.exitCode = 1;
});
