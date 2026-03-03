import { Router } from "express";
import { ZodError } from "zod";
import { NextFunction, Request, Response } from "express";
import {
  createRunResponseSchema,
  createRunRequestSchema,
  reportResponseSchema,
  runStatusResponseSchema
} from "../../db/schema";
import { createRun, getReport, getRun, markRunQueued } from "../../db/repositories";
import { enqueueRun } from "../../queue";
import { newId } from "../../utils/hash";

export const runsRouter = Router();

runsRouter.post("/", async (req, res, next) => {
  try {
    const payload = createRunRequestSchema.parse(req.body);
    const runId = await createRun(payload, newId());
    await enqueueRun(runId);

    res.status(202).json(
      createRunResponseSchema.parse({
        runId,
        status: "queued"
      })
    );
  } catch (error) {
    next(error);
  }
});

runsRouter.get("/:runId", async (req, res, next) => {
  try {
    const run = await getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ error: "run not found" });
      return;
    }

    res.json(
      runStatusResponseSchema.parse({
        runId: run.id,
        status: run.status,
        currentStep: run.current_step ?? undefined,
        startedAt: run.started_at?.toISOString(),
        finishedAt: run.finished_at?.toISOString(),
        error: run.error ?? undefined
      })
    );
  } catch (error) {
    next(error);
  }
});

runsRouter.get("/:runId/report", async (req, res, next) => {
  try {
    const report = await getReport(req.params.runId);
    if (!report) {
      res.status(404).json({ error: "report not found" });
      return;
    }

    res.json(reportResponseSchema.parse(report));
  } catch (error) {
    next(error);
  }
});

runsRouter.post("/:runId/retry", async (req, res, next) => {
  try {
    const run = await getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ error: "run not found" });
      return;
    }

    await markRunQueued(run.id);
    await enqueueRun(run.id);

    res.status(202).json(
      createRunResponseSchema.parse({
        runId: run.id,
        status: "queued"
      })
    );
  } catch (error) {
    next(error);
  }
});

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof ZodError) {
    res.status(400).json({ error: "invalid_request", details: error.flatten() });
    return;
  }

  if (error instanceof Error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(500).json({ error: "unknown error" });
}
