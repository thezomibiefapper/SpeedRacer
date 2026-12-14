import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export type Database = NodePgDatabase;

type HyperdriveBinding = {
  connectionString?: string;
};

type GlobalDbCache = typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __arenaNextJsPostgresqlUrl?: string;
};

function isCloudflareWorker(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

function readCloudflareEnv(): Record<string, unknown> | null {
  try {
    const ctx = getCloudflareContext();
    return (ctx?.env as Record<string, unknown> | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve the PostgreSQL connection string from Cloudflare Hyperdrive,
 * Cloudflare Worker env bindings, or standard Node.js `process.env.DATABASE_URL`.
 */
export function getDatabaseUrl(): string | null {
  const cfEnv = readCloudflareEnv();
  const hyperdrive = cfEnv?.HYPERDRIVE as HyperdriveBinding | undefined;
  if (hyperdrive?.connectionString) {
    return hyperdrive.connectionString;
  }

  const cfUrl = typeof cfEnv?.DATABASE_URL === "string" ? cfEnv.DATABASE_URL.trim() : "";
  if (cfUrl) return cfUrl;

  const envUrl = process.env.DATABASE_URL?.trim() ?? "";
  if (envUrl) return envUrl;

  return null;
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseUrl() !== null;
}

function getNodePool(connectionString: string): Pool {
  const cache = globalThis as GlobalDbCache;
  if (cache.__arenaNextJsPostgresqlPool && cache.__arenaNextJsPostgresqlUrl === connectionString) {
    return cache.__arenaNextJsPostgresqlPool;
  }
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 8000,
  });
  cache.__arenaNextJsPostgresqlPool = pool;
  cache.__arenaNextJsPostgresqlUrl = connectionString;
  return pool;
}

/**
 * Run a database operation safely on both Node.js and Cloudflare Workers.
 *
 * Cloudflare Workers disallow sharing TCP I/O objects across requests, so each
 * worker invocation uses a request-scoped Pool that is closed in `finally`.
 * Standard Node.js environments reuse a shared connection pool.
 */
export async function withDb<T>(fn: (db: Database) => Promise<T>): Promise<T> {
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (isCloudflareWorker()) {
    const pool = new Pool({
      connectionString,
      max: 1,
      maxUses: 1,
      connectionTimeoutMillis: 8000,
    });
    try {
      return await fn(drizzle(pool));
    } finally {
      await pool.end().catch(() => undefined);
    }
  }

  const pool = getNodePool(connectionString);
  return fn(drizzle(pool));
}
