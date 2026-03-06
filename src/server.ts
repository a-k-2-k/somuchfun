import express from "express";
import pinoHttp from "pino-http";
import path from "path";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { runsRouter, errorHandler } from "./api/routes/runs";
import { getWorkerHeartbeat, redis } from "./queue";
import { query } from "./db/client";

const app = express();

app.use(express.json({ limit: "2mb" }));
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { method: req.method, url: req.url };
      }
    }
  })
);

app.use(express.static(path.resolve(process.cwd(), "public")));

app.get("/", (_req, res) => {
  res.sendFile(path.resolve(process.cwd(), "public/index.html"));
});

app.get("/healthz", async (_req, res) => {
  const details = {
    db: "down" as "up" | "down",
    redis: "down" as "up" | "down",
    workerHeartbeat: null as string | null,
    workerHealthy: false
  };

  try {
    await query("SELECT 1");
    details.db = "up";
  } catch {
    details.db = "down";
  }

  try {
    await redis.ping();
    details.redis = "up";
  } catch {
    details.redis = "down";
  }

  try {
    details.workerHeartbeat = await getWorkerHeartbeat();
    if (details.workerHeartbeat) {
      const ageMs = Date.now() - new Date(details.workerHeartbeat).getTime();
      details.workerHealthy = ageMs < 60_000;
    }
  } catch {
    details.workerHealthy = false;
  }

  const ok = details.db === "up" && details.redis === "up";
  res.status(ok ? 200 : 503).json({
    ok,
    service: "zillow-agent-web",
    details
  });
});

app.get("/readyz", async (_req, res) => {
  try {
    await query("SELECT 1");
    await redis.ping();
    res.status(200).json({ ready: true });
  } catch {
    res.status(503).json({ ready: false });
  }
});

app.use("/v1/runs", runsRouter);
app.use(errorHandler);

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "web server listening");
});
