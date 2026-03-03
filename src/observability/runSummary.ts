import { query } from "../db/client";

export type RunStepSummary = {
  stepName: string;
  status: string;
  durationMs: number | null;
  startedAt: string;
  finishedAt: string | null;
};

export type RunSummary = {
  runId: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  steps: RunStepSummary[];
};

export async function getRunSummary(runId: string): Promise<RunSummary | null> {
  const runResult = await query<{
    id: string;
    status: string;
    started_at: Date | null;
    finished_at: Date | null;
  }>(
    `SELECT id, status, started_at, finished_at
     FROM runs
     WHERE id = $1`,
    [runId]
  );

  const run = runResult.rows[0];
  if (!run) return null;

  const stepsResult = await query<{
    step_name: string;
    status: string;
    duration_ms: number | null;
    started_at: Date;
    finished_at: Date | null;
  }>(
    `SELECT step_name, status, duration_ms, started_at, finished_at
     FROM run_steps
     WHERE run_id = $1
     ORDER BY started_at ASC`,
    [runId]
  );

  return {
    runId: run.id,
    status: run.status,
    startedAt: run.started_at?.toISOString() ?? null,
    finishedAt: run.finished_at?.toISOString() ?? null,
    steps: stepsResult.rows.map((row) => ({
      stepName: row.step_name,
      status: row.status,
      durationMs: row.duration_ms,
      startedAt: row.started_at.toISOString(),
      finishedAt: row.finished_at?.toISOString() ?? null
    }))
  };
}
