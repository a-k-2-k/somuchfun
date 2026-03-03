import { readFile } from "fs/promises";
import path from "path";
import { pool } from "./client";
import { logger } from "../utils/logger";

async function runMigrations(): Promise<void> {
  const migrationPath = path.join(__dirname, "migrations", "001_init.sql");
  const sql = await readFile(migrationPath, "utf8");
  await pool.query(sql);
  logger.info({ migrationPath }, "migrations completed");
}

runMigrations()
  .then(async () => {
    await pool.end();
  })
  .catch(async (error) => {
    logger.error({ error }, "migration failed");
    await pool.end();
    process.exitCode = 1;
  });
