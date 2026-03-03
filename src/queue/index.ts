import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env";

export const QUEUE_NAME = "zillow-runs";
export const JOB_NAME = "process-run" as const;
export const REDIS_CONNECTION = { url: env.REDIS_URL };

export const redis = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false
});

export const runQueue = new Queue<{ runId: string }, void, typeof JOB_NAME>(QUEUE_NAME, {
  connection: REDIS_CONNECTION
});

export async function enqueueRun(runId: string): Promise<void> {
  await runQueue.add(
    JOB_NAME,
    { runId },
    {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 200
    }
  );
}

const HEARTBEAT_KEY = "zillow-agent:worker:heartbeat";

export async function updateWorkerHeartbeat(): Promise<void> {
  await redis.set(HEARTBEAT_KEY, new Date().toISOString(), "EX", 60);
}

export async function getWorkerHeartbeat(): Promise<string | null> {
  return redis.get(HEARTBEAT_KEY);
}
