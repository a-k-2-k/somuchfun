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
  const grounded = report.topPicks.filter((pick) => /\$\d|value index/i.test(pick.summary)).length;
  const score = total === 0 ? 0 : grounded / total;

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
  logger.error({ error }, "faithfulness eval failed");
  process.exitCode = 1;
});
